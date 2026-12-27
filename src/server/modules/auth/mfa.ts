import { z } from "zod";
import { type AppEnv, Problem } from "../../core/contracts";
import { atomic, guard, hash, now, one, sql, uid } from "../../core/db";
import {
  base32,
  randomToken,
  seal,
  unseal,
  verifyTotp,
} from "../../core/crypto";
import { key } from "../../core/idempotency";
import { rateLimit } from "./session";
import { passwordProof } from "./credential-proof";

import type { Context } from "hono";

export async function enrollMfa(c: Context<AppEnv>) {
  const body = z
      .object({ password: z.string().max(128) })
      .parse(await c.req.json()),
    user = c.get("user");
  const proof = await passwordProof(c, body.password);
  const security = await one(
    c.env.DB,
    "SELECT mfa_enabled FROM account_security WHERE user_id=?",
    user.id,
  );
  if (security?.mfa_enabled)
    throw new Problem(
      409,
      "MFA_ALREADY_ENABLED",
      "La autenticación de dos factores ya está activa.",
    );
  const secret = base32(crypto.getRandomValues(new Uint8Array(20))),
    encrypted = await seal(secret, c.env.AUTH_SECRET, "mfa:" + user.id);
  await c.env.DB.batch([
    ...proof.statements,
    sql(
      c.env.DB,
      "INSERT INTO mfa_enrollments VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET ciphertext=excluded.ciphertext,expires_at=excluded.expires_at",
      user.id,
      encrypted,
      new Date(Date.now() + 600000).toISOString(),
    ),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
  ]);
  return c.json({
    secret,
    uri: `otpauth://totp/${encodeURIComponent("Microstore:" + user.email)}?secret=${secret}&issuer=Microstore&algorithm=SHA1&digits=6&period=30`,
  });
}

export async function confirmMfa(c: Context<AppEnv>) {
  await rateLimit(c.env.DB, "mfa-confirm:" + c.get("user").id, 10, 900);
  const body = z
      .object({ code: z.string().regex(/^\d{6}$/) })
      .parse(await c.req.json()),
    user = c.get("user"),
    pending = await one(
      c.env.DB,
      "SELECT * FROM mfa_enrollments WHERE user_id=? AND expires_at>?",
      user.id,
      now(),
    );
  if (!pending)
    throw new Problem(
      409,
      "ENROLLMENT_EXPIRED",
      "Vuelve a iniciar la configuración de dos factores.",
    );
  const step = await verifyTotp(
    await unseal(pending.ciphertext, c.env.AUTH_SECRET, "mfa:" + user.id),
    body.code,
  );
  if (step === null)
    throw new Problem(422, "MFA_INVALID", "El código no coincide.");
  const codes = Array.from({ length: 10 }, () => randomToken().slice(0, 20));
  const statements = [
    guard(
      c.env.DB,
      "EXISTS(SELECT 1 FROM users u LEFT JOIN account_security s ON s.user_id=u.id WHERE u.id=? AND u.active=1 AND COALESCE(s.password_version,1)=? AND COALESCE(s.mfa_enabled,0)=0)",
      user.id,
      user.auth_version ?? 1,
    ),
    guard(
      c.env.DB,
      "EXISTS(SELECT 1 FROM mfa_enrollments WHERE user_id=? AND ciphertext=? AND expires_at>?)",
      user.id,
      pending.ciphertext,
      now(),
    ),
    sql(
      c.env.DB,
      "INSERT INTO account_security(user_id,mfa_enabled,mfa_ciphertext,mfa_last_step) VALUES(?,1,?,?) ON CONFLICT(user_id) DO UPDATE SET mfa_enabled=1,mfa_ciphertext=excluded.mfa_ciphertext,mfa_last_step=excluded.mfa_last_step",
      user.id,
      pending.ciphertext,
      step,
    ),
    sql(c.env.DB, "DELETE FROM mfa_enrollments WHERE user_id=?", user.id),
    sql(c.env.DB, "DELETE FROM recovery_codes WHERE user_id=?", user.id),
  ];
  for (const code of codes)
    statements.push(
      sql(
        c.env.DB,
        "INSERT INTO recovery_codes(user_id,code_hash) VALUES(?,?)",
        user.id,
        await hash(code),
      ),
    );
  await c.env.DB.batch([
    ...statements,
    sql(c.env.DB, "DELETE FROM transaction_guards"),
    sql(
      c.env.DB,
      "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at) VALUES(?,?,?,?,?,?)",
      uid(),
      user.id,
      "mfa-enable",
      user.id,
      c.get("requestId"),
      now(),
    ),
  ]);
  return c.json({ ok: true, recovery_codes: codes });
}

export async function disableMfa(c: Context<AppEnv>) {
  const body = z
      .object({ password: z.string().max(128), otp: z.string().min(6).max(80) })
      .parse(await c.req.json()),
    user = c.get("user"),
    proof = await passwordProof(c, body.password, body.otp);
  return c.json(
    await atomic(
      c.env.DB,
      "mfa-disable:" + user.id,
      key(c),
      body,
      { ok: true },
      [
        ...proof.statements,
        sql(
          c.env.DB,
          "UPDATE account_security SET mfa_enabled=0,mfa_ciphertext=NULL,mfa_last_step=-1 WHERE user_id=?",
          user.id,
        ),
        sql(c.env.DB, "DELETE FROM recovery_codes WHERE user_id=?", user.id),
      ],
      user,
      c.get("requestId"),
      user.id,
    ),
  );
}

export async function renewRecoveryCodes(c: Context<AppEnv>) {
  const body = z
      .object({ password: z.string().max(128), otp: z.string().min(6).max(80) })
      .parse(await c.req.json()),
    user = c.get("user"),
    security = await one(
      c.env.DB,
      "SELECT mfa_enabled FROM account_security WHERE user_id=?",
      user.id,
    );
  if (!security?.mfa_enabled)
    throw new Problem(
      409,
      "MFA_REQUIRED",
      "Activa dos factores antes de renovar los códigos.",
    );
  const proof = await passwordProof(c, body.password, body.otp),
    codes = Array.from({ length: 10 }, () => randomToken().slice(0, 20));
  await c.env.DB.batch([
    ...proof.statements,
    sql(c.env.DB, "DELETE FROM recovery_codes WHERE user_id=?", user.id),
    ...(await Promise.all(
      codes.map(async (code) =>
        sql(
          c.env.DB,
          "INSERT INTO recovery_codes(user_id,code_hash) VALUES(?,?)",
          user.id,
          await hash(code),
        ),
      ),
    )),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
    sql(
      c.env.DB,
      "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at) VALUES(?,?,?,?,?,?)",
      uid(),
      user.id,
      "recovery-codes-renewed",
      user.id,
      c.get("requestId"),
      now(),
    ),
  ]);
  return c.json({ recovery_codes: codes });
}
