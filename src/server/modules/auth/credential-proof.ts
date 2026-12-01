import type { Database } from "../../../runtime/contracts";
import { Problem } from "../../core/contracts";
import { guard, hash, one, sql } from "../../core/db";
import { unseal, verifyTotp } from "../../core/crypto";
import { verifyPassword } from "./password";
import { rateLimit } from "./session";

export async function secondFactor(
  db: Database,
  userId: string,
  code: string | undefined,
  secret: string | undefined,
) {
  const security = await one(
    db,
    "SELECT * FROM account_security WHERE user_id=?",
    userId,
  );
  if (!security?.mfa_enabled)
    return [
      guard(
        db,
        "NOT EXISTS(SELECT 1 FROM account_security WHERE user_id=? AND mfa_enabled=1)",
        userId,
      ),
    ];
  if (!code)
    throw new Problem(
      401,
      "MFA_REQUIRED",
      "Ingresa tu código de autenticación de dos factores.",
    );
  if (/^\d{6}$/.test(code)) {
    const step = await verifyTotp(
      await unseal(security.mfa_ciphertext, secret, "mfa:" + userId),
      code,
      security.mfa_last_step,
    );
    if (step === null)
      throw new Problem(
        401,
        "MFA_INVALID",
        "El código no es válido o ya fue usado. Espera el siguiente código.",
      );
    return [
      guard(
        db,
        "EXISTS(SELECT 1 FROM account_security WHERE user_id=? AND mfa_enabled=1 AND mfa_ciphertext=? AND mfa_last_step<?)",
        userId,
        security.mfa_ciphertext,
        step,
      ),
      sql(
        db,
        "UPDATE account_security SET mfa_last_step=? WHERE user_id=?",
        step,
        userId,
      ),
    ];
  }
  const codeHash = await hash(code.replaceAll("-", "").toLowerCase());
  if (
    !(await one(
      db,
      "SELECT code_hash FROM recovery_codes WHERE user_id=? AND code_hash=? AND used=0",
      userId,
      codeHash,
    ))
  )
    throw new Problem(
      401,
      "MFA_INVALID",
      "El código de recuperación no es válido.",
    );
  return [
    guard(
      db,
      "EXISTS(SELECT 1 FROM account_security WHERE user_id=? AND mfa_enabled=1 AND mfa_ciphertext=?)",
      userId,
      security.mfa_ciphertext,
    ),
    guard(
      db,
      "EXISTS(SELECT 1 FROM recovery_codes WHERE user_id=? AND code_hash=? AND used=0)",
      userId,
      codeHash,
    ),
    sql(
      db,
      "UPDATE recovery_codes SET used=1 WHERE user_id=? AND code_hash=?",
      userId,
      codeHash,
    ),
  ];
}

export async function passwordProof(c: any, password: string, otp?: string) {
  const user = c.get("user"),
    record = await one(c.env.DB, "SELECT * FROM users WHERE id=?", user.id);
  await rateLimit(c.env.DB, "sensitive:" + user.id, 10, 900);
  if (!record || !(await verifyPassword(password, record.password_hash)))
    throw new Problem(
      403,
      "PASSWORD_INVALID",
      "La contraseña actual no es correcta.",
    );
  return {
    record,
    statements: [
      guard(
        c.env.DB,
        "EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=? AND active=1)",
        user.id,
        record.password_hash,
      ),
      ...(await secondFactor(c.env.DB, user.id, otp, c.env.AUTH_SECRET)),
    ],
  };
}
