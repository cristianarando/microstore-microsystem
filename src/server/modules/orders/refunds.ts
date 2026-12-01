import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import {
  atomic,
  cashMovement,
  guard,
  now,
  one,
  openCashForOutflow,
  replay,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";

export const refundRoutes = new Hono<AppEnv>();

refundRoutes.post("/admin/returns/:id/refund", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = z
      .object({
        method: z.enum(["CASH", "BANK_TRANSFER", "BANK_QR"]),
        verified: z.literal(true),
        reference: z.string().trim().max(100).optional(),
        note: z.string().max(500).default(""),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id"),
    scope = "refund:" + id,
    operation = key(c);
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const ret = await one(
    db,
    "SELECT r.amount,o.code FROM branch_returns r JOIN branch_orders o ON o.id=r.order_id WHERE r.id=? AND NOT EXISTS(SELECT 1 FROM exchanges x WHERE x.return_id=r.id)",
    id,
  );
  if (!ret || ret.amount <= 0)
    throw new Problem(409, "REFUND_INVALID", "No hay importe reembolsable.");
  const refund = uid(),
    statements = [
      sql(
        db,
        "INSERT INTO refunds VALUES(?,?,NULL,?,?,?,?)",
        refund,
        id,
        ret.amount,
        body.method,
        user.id,
        now(),
      ),
      sql(
        db,
        "INSERT INTO refund_details VALUES(?,?,?)",
        refund,
        body.reference || null,
        body.note,
      ),
    ];
  if (body.method === "CASH") {
    const outflow = await openCashForOutflow(db, user.id, ret.amount);
    statements.push(
      outflow.guardStatement,
      cashMovement(
        db,
        outflow.session.id,
        -ret.amount,
        "REFUND",
        refund,
        "Reembolso por devolución " + ret.code,
        user.id,
      ),
    );
  }
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { ok: true },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});

refundRoutes.post("/admin/orders/:id/refund", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = z
      .object({
        method: z.enum(["CASH", "BANK_TRANSFER", "BANK_QR"]),
        verified: z.literal(true),
        reference: z.string().trim().max(100).optional(),
        note: z.string().max(500).default(""),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id"),
    scope = "cancel-refund:" + id,
    operation = key(c);
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const order = await one(
    db,
    "SELECT o.*,p.amount FROM branch_orders o JOIN branch_payments p ON p.order_id=o.id WHERE o.id=? AND o.status='CANCELLED'",
    id,
  );
  if (!order || order.amount <= 0)
    throw new Problem(
      409,
      "REFUND_INVALID",
      "No hay cobro cancelado para reembolsar.",
    );
  const refund = uid(),
    statements = [
      guard(
        db,
        "EXISTS(SELECT 1 FROM branch_orders WHERE id=? AND status='CANCELLED')",
        id,
      ),
      sql(
        db,
        "INSERT INTO refunds VALUES(?,NULL,?,?,?,?,?)",
        refund,
        id,
        order.amount,
        body.method,
        user.id,
        now(),
      ),
      sql(
        db,
        "INSERT INTO refund_details VALUES(?,?,?)",
        refund,
        body.reference || null,
        body.note,
      ),
    ];
  if (body.method === "CASH") {
    const outflow = await openCashForOutflow(db, user.id, order.amount);
    statements.push(
      outflow.guardStatement,
      cashMovement(
        db,
        outflow.session.id,
        -order.amount,
        "REFUND",
        refund,
        "Reembolso por cancelación " + order.code,
        user.id,
      ),
    );
  }
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { ok: true },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});
