import { Hono } from "hono";
import { z } from "zod";
import { type AppEnv, Problem, authorize } from "../../core/contracts";
import { atomic, guard, hash, now, one, rotateCredentials, rows, sql, uid } from "../../core/db";
import { randomToken } from "../../core/crypto";
import { credentialFingerprint, key } from "../../core/idempotency";
import { passwordHash } from "./password";
import { currentUser, extractSessionCookie } from "./session";
import { passwordProof } from "./credential-proof";
import { enrollMfa, confirmMfa, disableMfa, renewRecoveryCodes } from "./mfa";

export const accountRoutes = new Hono<AppEnv>();

accountRoutes.use("*", async (c, next) => {
  const user = await currentUser(c.req.raw, c.env.DB);
  if (!user)
    throw new Problem(401, "UNAUTHORIZED", "Inicia sesión para continuar.");
  c.set("user", user);
  await next();
});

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
      "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at) VALUES(?,?,?,?,?,?)",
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


accountRoutes.post("/mfa/enroll", enrollMfa);
accountRoutes.post("/mfa/confirm", confirmMfa);
accountRoutes.post("/mfa/disable", disableMfa);
accountRoutes.post("/mfa/recovery-codes", renewRecoveryCodes);
