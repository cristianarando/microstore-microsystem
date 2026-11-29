import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, text, type AppEnv } from "../../core/contracts";
import {
  atomic,
  guard,
  now,
  one,
  rotateCredentials,
  rows,
  sql,
  uid,
} from "../../core/db";
import { credentialFingerprint, key } from "../../core/idempotency";
import { passwordHash, passwordProof } from "../auth";

export const teamRoutes = new Hono<AppEnv>();

teamRoutes.get("/team", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(
    await rows(
      c.env.DB,
      "SELECT id,name,email,role,active,created_at FROM users ORDER BY created_at",
    ),
  );
});

teamRoutes.post("/team", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
      .object({
        name: text,
        email: z
          .email()
          .max(200)
          .transform((s) => s.toLowerCase()),
        password: z.string().min(12).max(128),
        role: z.enum(["ADMIN", "SELLER", "INVENTORY"]),
      })
      .parse(await c.req.json()),
    id = uid();
  if (await one(c.env.DB, "SELECT id FROM users WHERE email=?", body.email))
    throw new Problem(
      409,
      "EMAIL_IN_USE",
      "Ya existe un usuario registrado con ese correo electrónico.",
    );
  return c.json(
    await atomic(
      c.env.DB,
      "team-create:" + user.id,
      key(c),
      await credentialFingerprint(c.env.AUTH_SECRET, body),
      { id },
      [
        sql(
          c.env.DB,
          "INSERT INTO users VALUES(?,?,?,?,?,1,?)",
          id,
          body.name,
          body.email,
          await passwordHash(body.password),
          body.role,
          now(),
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

teamRoutes.post("/team/:id/status", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z.object({ active: z.boolean() }).parse(await c.req.json()),
    id = c.req.param("id");
  if (id === user.id)
    throw new Problem(
      409,
      "OWNER_REQUIRED",
      "No puedes desactivar tu propia cuenta.",
    );
  return c.json(
    await atomic(
      c.env.DB,
      "team-status:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM users WHERE id=? AND role<>'OWNER')",
          id,
        ),
        sql(
          c.env.DB,
          "UPDATE users SET active=? WHERE id=?",
          body.active ? 1 : 0,
          id,
        ),
        ...rotateCredentials(c.env.DB, id),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

teamRoutes.post("/team/:id/password", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
      .object({
        current_password: z.string().min(1).max(128),
        otp: z.string().max(80).optional(),
        password: z.string().min(12).max(128),
        reason: z.string().min(3).max(500),
      })
      .parse(await c.req.json()),
    id = c.req.param("id");
  if (id === user.id)
    throw new Problem(
      403,
      "OWNER_ACCOUNT",
      "Cambia tu contraseña desde Mi cuenta.",
    );
  const proof = await passwordProof(c, body.current_password, body.otp);
  return c.json(
    await atomic(
      c.env.DB,
      "employee-password:" + id,
      key(c),
      await credentialFingerprint(c.env.AUTH_SECRET, {
        password: body.password,
        reason: body.reason,
      }),
      { ok: true },
      [
        ...proof.statements,
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM users WHERE id=? AND role<>'OWNER')",
          id,
        ),
        sql(
          c.env.DB,
          "UPDATE users SET password_hash=? WHERE id=?",
          await passwordHash(body.password),
          id,
        ),
        ...rotateCredentials(c.env.DB, id),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
