import { allowedBranches } from "../store/branches";
import { Hono } from "hono";
import { z } from "zod";
import { Problem, type AppEnv } from "../../core/contracts";
import { guard, hash, now, one, rotateCredentials, sql, uid } from "../../core/db";
import { secondFactor } from "./credential-proof";
import { bytesToHex, passwordHash, verifyPassword } from "./password";
import { currentUser, extractSessionCookie, rateLimit } from "./session";

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/status", async (c) =>
  c.json({
    configured: !!(await one(c.env.DB, "SELECT id FROM users LIMIT 1")),
    demo: c.env.LOCAL_DEMO === "true",
  }),
);

authRoutes.post("/setup", async (c) => {
  await rateLimit(c.env.DB, "setup:" + c.env.CLIENT_IP, 5, 900);
  if (await one(c.env.DB, "SELECT id FROM users LIMIT 1"))
    throw new Problem(
      409,
      "ALREADY_CONFIGURED",
      "La instalación ya tiene un propietario.",
    );
  const body = z
    .object({
      token: z.string(),
      name: z.string().min(2).max(100),
      email: z
        .email()
        .max(200)
        .transform((s) => s.toLowerCase()),
      password: z.string().min(12).max(128),
      store_name: z.string().min(2).max(100),
    })
    .parse(await c.req.json());
  if (
    !c.env.SETUP_TOKEN ||
    (await hash(body.token)) !== (await hash(c.env.SETUP_TOKEN))
  )
    throw new Problem(
      403,
      "SETUP_DENIED",
      "El código de instalación no es válido.",
    );
  const id = uid();
  await c.env.DB.batch([
    sql(
      c.env.DB,
      "INSERT INTO transaction_guards SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM users) THEN 1 ELSE 0 END",
    ),
    sql(
      c.env.DB,
      "INSERT INTO users VALUES(?,?,?,?,?,1,?)",
      id,
      body.name,
      body.email,
      await passwordHash(body.password),
      "OWNER",
      now(),
    ),
    sql(
      c.env.DB,
      "INSERT INTO store_config(id,name,primary_color) VALUES(1,?,'#171717')",
      body.store_name,
    ),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
  ]);
  return c.json({ ok: true });
});

authRoutes.post("/login", async (c) => {
  const body = z
    .object({
      email: z
        .email()
        .max(200)
        .transform((s) => s.toLowerCase()),
      password: z.string().min(1).max(128),
      otp: z.string().max(80).optional(),
    })
    .parse(await c.req.json());
  await rateLimit(c.env.DB, "login-ip:" + c.env.CLIENT_IP, 30, 900);
  const loginPairKey =
    "login:" + c.env.CLIENT_IP + ":" + (await hash(body.email));
  await rateLimit(c.env.DB, loginPairKey, 8, 900);
  const user = await one(
    c.env.DB,
    "SELECT * FROM users WHERE email=? AND active=1",
    body.email,
  );
  const fallback =
    "scrypt-32768-8-3$00000000000000000000000000000000$" + "0".repeat(64);
  const valid = await verifyPassword(
    body.password,
    user?.password_hash ?? fallback,
  );
  if (!user || !valid)
    throw new Problem(
      401,
      "INVALID_CREDENTIALS",
      "El correo o la contraseña no son correctos.",
    );
  const factors = await secondFactor(
    c.env.DB,
    user.id,
    body.otp,
    c.env.AUTH_SECRET,
  );
  const token = bytesToHex(crypto.getRandomValues(new Uint8Array(32))),
    tokenHash = await hash(token);
  await c.env.DB.batch([
    guard(
      c.env.DB,
      "EXISTS(SELECT 1 FROM users WHERE id=? AND password_hash=? AND active=1)",
      user.id,
      user.password_hash,
    ),
    ...factors,
    sql(
      c.env.DB,
      "INSERT INTO sessions VALUES(?,?,?)",
      tokenHash,
      user.id,
      new Date(Date.now() + 8 * 3600000).toISOString(),
    ),
    sql(
      c.env.DB,
      "INSERT INTO session_details VALUES(?,?,?,?)",
      tokenHash,
      uid(),
      now(),
      (c.req.header("user-agent") ?? "Navegador").slice(0, 200),
    ),
    sql(c.env.DB, "DELETE FROM sessions WHERE expires_at<=?", now()),
    sql(c.env.DB, "DELETE FROM rate_limits WHERE key=?", loginPairKey),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
    sql(
      c.env.DB,
      "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at) VALUES(?,?,?,?,?,?)",
      uid(),
      user.id,
      "login",
      user.id,
      c.get("requestId"),
      now(),
    ),
  ]);
  c.header(
    "Set-Cookie",
    `microstore_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=28800`,
  );
  return c.json({
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    branch_ids: (
      await allowedBranches(c.env.DB, { id: user.id, role: user.role })
    ).map((b) => b.id),
  });
});

authRoutes.get("/me", async (c) => {
  const user = await currentUser(c.req.raw, c.env.DB);
  if (!user)
    throw new Problem(401, "UNAUTHORIZED", "Inicia sesión para continuar.");
  return c.json({
    ...user,
    branch_ids: (await allowedBranches(c.env.DB, user)).map((b) => b.id),
  });
});

authRoutes.post("/logout", async (c) => {
  const token = extractSessionCookie(c.req.header("cookie"));
  if (token)
    await sql(
      c.env.DB,
      "DELETE FROM sessions WHERE token_hash=?",
      await hash(token),
    ).run();
  c.header(
    "Set-Cookie",
    "microstore_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0",
  );
  return c.json({ ok: true });
});

authRoutes.post("/recovery/request", async (c) => {
  await rateLimit(c.env.DB, "recovery:" + c.env.CLIENT_IP, 5, 900);
  return c.json({
    message:
      "Para recuperar el acceso, comunícate con el propietario del comercio. La identidad se verifica por un canal independiente.",
  });
});

authRoutes.post("/recovery/confirm", async (c) => {
  const body = z
    .object({
      token: z.string().min(32).max(128),
      password: z.string().min(12).max(128),
      otp: z.string().max(80).optional(),
    })
    .parse(await c.req.json());
  await rateLimit(c.env.DB, "recovery-confirm:" + c.env.CLIENT_IP, 8, 900);
  const tokenHash = await hash(body.token),
    reset = await one(
      c.env.DB,
      "SELECT r.*,u.active FROM password_resets r JOIN users u ON u.id=r.user_id WHERE token_hash=? AND used=0 AND expires_at>?",
      tokenHash,
      now(),
    );
  if (!reset || !reset.active)
    throw new Problem(
      422,
      "RECOVERY_INVALID",
      "El enlace expiró o ya fue usado. Solicita otro al propietario.",
    );
  const factors = await secondFactor(
    c.env.DB,
    reset.user_id,
    body.otp,
    c.env.AUTH_SECRET,
  );
  await c.env.DB.batch([
    guard(
      c.env.DB,
      "EXISTS(SELECT 1 FROM password_resets WHERE token_hash=? AND used=0 AND expires_at>?)",
      tokenHash,
      now(),
    ),
    ...factors,
    sql(
      c.env.DB,
      "UPDATE password_resets SET used=1 WHERE token_hash=?",
      tokenHash,
    ),
    sql(
      c.env.DB,
      "UPDATE users SET password_hash=? WHERE id=?",
      await passwordHash(body.password),
      reset.user_id,
    ),
    ...rotateCredentials(c.env.DB, reset.user_id),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
    sql(
      c.env.DB,
      "INSERT INTO audit_logs(id,actor_id,action,entity_id,request_id,created_at) VALUES(?,?,?,?,?,?)",
      uid(),
      reset.user_id,
      "password-recovery",
      reset.user_id,
      c.get("requestId"),
      now(),
    ),
  ]);
  return c.json({ ok: true });
});
