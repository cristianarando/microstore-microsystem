import { Hono } from "hono";
import { z } from "zod";
import { authorize, partialRefund, Problem, type AppEnv } from "../../core/contracts";
import {
  atomic,
  cashMovement,
  guard,
  movement,
  now,
  one,
  openCashForOutflow,
  replay,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";

export const returnRoutes = new Hono<AppEnv>();

returnRoutes.post("/admin/orders/:id/returns", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = z
      .object({
        item_id: z.string(),
        quantity: z.number().int().min(1).max(10000),
        restock: z.boolean(),
        reason: z.string().min(3).max(500),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    orderId = c.req.param("id"),
    scope = "return:" + orderId,
    operation = key(c);
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const item = await one(
    db,
    "SELECT i.* FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.id=? AND i.order_id=? AND o.status='FULFILLED'",
    body.item_id,
    orderId,
  );
  if (!item)
    throw new Problem(
      409,
      "RETURN_INVALID",
      "Selecciona una línea de una venta entregada.",
    );
  const id = uid(),
    amount = partialRefund(
      item.quantity * item.unit_price - item.line_discount,
      item.quantity,
      item.returned,
      body.quantity,
    );
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM order_items WHERE id=? AND returned=?)",
      item.id,
      item.returned,
    ),
    sql(
      db,
      "UPDATE order_items SET returned=returned+? WHERE id=?",
      body.quantity,
      item.id,
    ),
    sql(
      db,
      "INSERT INTO returns VALUES(?,?,?,?,?,?,?,?,?)",
      id,
      orderId,
      item.id,
      body.quantity,
      body.restock ? 1 : 0,
      amount,
      body.reason,
      user.id,
      now(),
    ),
  ];
  if (body.restock)
    statements.push(
      sql(
        db,
        "UPDATE inventory SET avg_cost=CASE WHEN on_hand=0 THEN ? WHEN avg_cost IS NULL OR ? IS NULL THEN NULL ELSE CAST(((on_hand*avg_cost+?*?)*2+on_hand+?)/(2*(on_hand+?)) AS INTEGER) END,on_hand=on_hand+? WHERE variant_id=?",
        item.unit_cost,
        item.unit_cost,
        body.quantity,
        item.unit_cost,
        body.quantity,
        body.quantity,
        body.quantity,
        item.variant_id,
      ),
      movement(
        db,
        item.variant_id,
        body.quantity,
        0,
        "RETURN_IN",
        id,
        body.reason,
        user.id,
        item.unit_cost,
      ),
    );
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { id, amount, status: amount ? "REFUND_PENDING" : "NO_REFUND_DUE" },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});

returnRoutes.post("/admin/returns/:id/refund", async (c) => {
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
    "SELECT r.amount,o.code FROM returns r JOIN orders o ON o.id=r.order_id WHERE r.id=?",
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

returnRoutes.post("/admin/orders/:id/refund", async (c) => {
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
    "SELECT o.*,p.amount FROM orders o JOIN payments p ON p.order_id=o.id WHERE o.id=? AND o.status='CANCELLED'",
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
        "EXISTS(SELECT 1 FROM orders WHERE id=? AND status='CANCELLED')",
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
