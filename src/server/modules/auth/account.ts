import type { Database } from "../../../runtime/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { type AppEnv, Problem, authorize } from "../../core/contracts";
import {
  atomic,
  guard,
  hash,
  now,
  one,
  rotateCredentials,
  rows,
  sql,
  uid,
} from "../../core/db";
import { base32, randomToken, seal, unseal, verifyTotp } from "../../core/crypto";
import { credentialFingerprint, key } from "../../core/idempotency";
import { passwordHash, verifyPassword } from "./password";
import { currentUser, extractSessionCookie, rateLimit } from "./session";

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.use("*", async (c, next) => {
  const user = await currentUser(c.req.raw, c.env.DB);
  if (!user)
    throw new Problem(401, "UNAUTHORIZED", "Inicia sesión para continuar.");
  c.set("user", user);
  await next();
});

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

accountRoutes.get("/security", async (c) => {
  const record = await one(
    c.env.DB,
    "SELECT mfa_enabled FROM account_security WHERE user_id=?",
    c.get("user").id,
  );
  return c.json({
    mfa_enabled: !!record?.mfa_enabled,
    mfa_available: !!c.env.AUTH_SECRET,
  });
});

accountRoutes.post("/password", async (c) => {
  const body = z
      .object({
        current_password: z.string().max(128),
        new_password: z.string().min(12).max(128),
        otp: z.string().max(80).optional(),
      })
      .parse(await c.req.json()),
    user = c.get("user"),
    proof = await passwordProof(c, body.current_password, body.otp);
  return c.json(
    await atomic(
      c.env.DB,
      "account-credentials:" + user.id,
      key(c),
      await credentialFingerprint(c.env.AUTH_SECRET, {
        password: body.new_password,
      }),
      { ok: true },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=?)",
          user.id,
          proof.record.password_hash,
        ),
        ...proof.statements,
        sql(
          c.env.DB,
          "UPDATE users SET password_hash=? WHERE id=?",
          await passwordHash(body.new_password),
          user.id,
        ),
        ...rotateCredentials(c.env.DB, user.id),
      ],
      user,
      c.get("requestId"),
      user.id,
    ),
  );
});

accountRoutes.get("/sessions", async (c) => {
  const token = extractSessionCookie(c.req.header("cookie")) ?? "",
    current = await hash(token);
  const result = await rows(
    c.env.DB,
    "SELECT s.token_hash,s.expires_at,d.public_id,d.created_at,d.agent FROM sessions s LEFT JOIN session_details d ON d.token_hash=s.token_hash WHERE s.user_id=? AND expires_at>? ORDER BY expires_at DESC",
    c.get("user").id,
    now(),
  );
  return c.json(
    await Promise.all(
      result.map(async (row) => ({
        id: row.public_id ?? (await hash("session-id:" + row.token_hash)),
        current: row.token_hash === current,
        created_at: row.created_at,
        expires_at: row.expires_at,
        agent: row.agent ?? "Sesión anterior",
      })),
    ),
  );
});

accountRoutes.post("/sessions/:id/revoke", async (c) => {
  const user = c.get("user"),
    sessions = await rows(
      c.env.DB,
      "SELECT s.token_hash,d.public_id FROM sessions s LEFT JOIN session_details d ON d.token_hash=s.token_hash WHERE s.user_id=?",
      user.id,
    );
  let found: string | null = null;
  for (const row of sessions)
    if (
      (row.public_id ?? (await hash("session-id:" + row.token_hash))) ===
      c.req.param("id")
    )
      found = row.token_hash;
  if (!found) throw new Problem(404, "NOT_FOUND", "Sesión no encontrada.");
  return c.json(
    await atomic(
      c.env.DB,
      "session-revoke:" + user.id,
      key(c),
      { id: c.req.param("id") },
      { ok: true },
      [
        sql(
          c.env.DB,
          "DELETE FROM sessions WHERE token_hash=? AND user_id=?",
          found,
          user.id,
        ),
      ],
      user,
      c.get("requestId"),
      user.id,
    ),
  );
});

accountRoutes.post("/mfa/enroll", async (c) => {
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
});

accountRoutes.post("/mfa/confirm", async (c) => {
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
      "INSERT INTO audit_logs VALUES(?,?,?,?,?,?)",
      uid(),
      user.id,
      "mfa-enable",
      user.id,
      c.get("requestId"),
      now(),
    ),
  ]);
  return c.json({ ok: true, recovery_codes: codes });
});

accountRoutes.post("/mfa/disable", async (c) => {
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
});

accountRoutes.post("/recovery-links/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
      .object({
        reason: z.string().min(3).max(500),
        password: z.string().max(128),
        otp: z.string().max(80).optional(),
      })
      .parse(await c.req.json()),
    proof = await passwordProof(c, body.password, body.otp),
    target = await one(
      c.env.DB,
      "SELECT id FROM users WHERE id=? AND active=1 AND role<>'OWNER'",
      c.req.param("id"),
    );
  if (!target) throw new Problem(404, "NOT_FOUND", "Empleado no encontrado.");
  const token = randomToken();
  await c.env.DB.batch([
    ...proof.statements,
    sql(c.env.DB, "DELETE FROM password_resets WHERE user_id=?", target.id),
    sql(
      c.env.DB,
      "INSERT INTO password_resets VALUES(?,?,?,0)",
      await hash(token),
      target.id,
      new Date(Date.now() + 900000).toISOString(),
    ),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
    sql(
      c.env.DB,
      "INSERT INTO audit_logs VALUES(?,?,?,?,?,?)",
      uid(),
      user.id,
      "recovery-link",
      target.id,
      c.get("requestId"),
      now(),
    ),
  ]);
  return c.json({
    url: new URL(c.req.url).origin + "/recuperar#token=" + token,
    expires_minutes: 15,
  });
});

accountRoutes.post("/mfa/recovery-codes", async (c) => {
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
      "INSERT INTO audit_logs VALUES(?,?,?,?,?,?)",
      uid(),
      user.id,
      "recovery-codes-renewed",
      user.id,
      c.get("requestId"),
      now(),
    ),
  ]);
  return c.json({ recovery_codes: codes });
});
