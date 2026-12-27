import type { Database } from "../../../runtime/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, text, type AppEnv } from "../../core/contracts";
import {
  atomic,
  guard,
  now,
  one,
  replay,
  rotateCredentials,
  rows,
  sql,
  uid,
} from "../../core/db";
import { credentialFingerprint, key } from "../../core/idempotency";
import { passwordHash, passwordProof } from "../auth";

export const teamRoutes = new Hono<AppEnv>();

const userHistorySql = (userIdRef: string) => `(
  EXISTS(SELECT 1 FROM audit_logs WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM orders WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM cash_sessions WHERE user_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM payments WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM purchase_receipts WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM returns WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM refunds WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM expenses WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM cash_movements WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM inventory_movements WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM order_history WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM attachments WHERE actor_id=${userIdRef}) OR
  EXISTS(SELECT 1 FROM import_jobs WHERE actor_id=${userIdRef})
)`;

function assignments(db: Database, id: string, branches: string[] | undefined) {
  if (!branches) return [];
  return [
    guard(
      db,
      "NOT EXISTS(SELECT 1 FROM cash_sessions WHERE user_id=? AND closed_at IS NULL AND branch_id NOT IN (" +
        branches.map(() => "?").join(",") +
        "))",
      id,
      ...branches,
    ),
    sql(db, "DELETE FROM staff_branches WHERE user_id=?", id),
    ...branches.map((b) =>
      sql(db, "INSERT INTO staff_branches VALUES(?,?)", id, b),
    ),
  ];
}

teamRoutes.get("/team", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(
    await rows(
      c.env.DB,
      `SELECT u.id,u.name,u.email,u.role,u.active,u.created_at,(SELECT json_group_array(branch_id) FROM staff_branches WHERE user_id=u.id) AS branch_ids,CASE WHEN ${userHistorySql("u.id")} THEN 1 ELSE 0 END AS has_history FROM users u ORDER BY u.created_at`,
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
        branches: z.array(text).min(1).optional(),
        role: z.enum(["ADMIN", "SELLER", "INVENTORY"]),
      })
      .parse(await c.req.json()),
    id = uid();
  const operation = key(c);
  const scope = "team-create:" + user.id;
  const fingerprint = await credentialFingerprint(c.env.AUTH_SECRET, body);
  const cached = await replay(c.env.DB, scope, operation, fingerprint);
  if (cached) return c.json(cached);
  if (await one(c.env.DB, "SELECT id FROM users WHERE email=?", body.email))
    throw new Problem(
      409,
      "EMAIL_IN_USE",
      "Ya existe un usuario registrado con ese correo electrónico.",
    );
  return c.json(
    await atomic(
      c.env.DB,
      scope,
      operation,
      fingerprint,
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
        ...assignments(c.env.DB, id, body.branches ?? undefined),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

teamRoutes.patch("/team/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
      .object({
        name: text,
        email: z
          .email()
          .max(200)
          .transform((s) => s.toLowerCase()),
        branches: z.array(text).min(1).optional(),
        role: z.enum(["ADMIN", "SELLER", "INVENTORY"]),
      })
      .parse(await c.req.json()),
    id = c.req.param("id"),
    db = c.env.DB;
  const existing = await one<{ id: string; email: string; role: string }>(
    db,
    "SELECT id,email,role FROM users WHERE id=?",
    id,
  );
  if (!existing) throw new Problem(404, "NOT_FOUND", "Empleado no encontrado.");
  if (id === user.id || existing.role === "OWNER")
    throw new Problem(
      403,
      "OWNER_ACCOUNT",
      "La cuenta de propietario no se puede modificar desde aquí.",
    );
  if (await one(db, "SELECT id FROM users WHERE email=? AND id<>?", body.email, id))
    throw new Problem(
      409,
      "EMAIL_IN_USE",
      "Ya existe un usuario registrado con ese correo electrónico.",
    );
  const shouldRotate =
    existing.email !== body.email || existing.role !== body.role;
  return c.json(
    await atomic(
      db,
      "team-edit:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM users WHERE id=? AND role<>'OWNER')",
          id,
        ),
        sql(
          db,
          "UPDATE users SET name=?,email=?,role=? WHERE id=?",
          body.name,
          body.email,
          body.role,
          id,
        ),
        ...assignments(db, id, body.branches),
        ...(shouldRotate ? rotateCredentials(db, id) : []),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

teamRoutes.delete("/team/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const id = c.req.param("id"),
    db = c.env.DB;
  const target = await one<{ id: string; role: string; has_history: number }>(
    db,
    `SELECT u.id,u.role,CASE WHEN ${userHistorySql("u.id")} THEN 1 ELSE 0 END AS has_history FROM users u WHERE u.id=?`,
    id,
  );
  if (!target) throw new Problem(404, "NOT_FOUND", "Empleado no encontrado.");
  if (id === user.id || target.role === "OWNER")
    throw new Problem(
      409,
      "OWNER_REQUIRED",
      "No puedes eliminar la cuenta de propietario.",
    );
  if (target.has_history)
    throw new Problem(
      409,
      "USER_HAS_HISTORY",
      "Esta persona ya registró operaciones o inicios de sesión. Desactívala para conservar la auditoría.",
    );
  return c.json(
    await atomic(
      db,
      "team-delete:" + id,
      key(c),
      { id },
      { ok: true },
      [
        guard(
          db,
          `EXISTS(SELECT 1 FROM users u WHERE u.id=? AND u.role<>'OWNER' AND NOT ${userHistorySql("u.id")})`,
          id,
        ),
        sql(db, "DELETE FROM sessions WHERE user_id=?", id),
        sql(db, "DELETE FROM password_resets WHERE user_id=?", id),
        sql(db, "DELETE FROM mfa_enrollments WHERE user_id=?", id),
        sql(db, "DELETE FROM recovery_codes WHERE user_id=?", id),
        sql(db, "DELETE FROM account_security WHERE user_id=?", id),
        sql(db, "DELETE FROM users WHERE id=? AND role<>'OWNER'", id),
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
