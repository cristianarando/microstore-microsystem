import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { publishStoreEvent } from "../../core/events";
import {
  atomic,
  cashMovement,
  guard,
  now,
  one,
  openCash,
  replay,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";

export const orderPaymentRoutes = new Hono<AppEnv>();

orderPaymentRoutes.post("/admin/orders/:id/payments", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const body = z
      .object({
        method: z.enum(["CASH", "BANK_TRANSFER", "BANK_QR"]),
        verified: z.literal(true),
        reference: z.string().max(100).optional(),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id"),
    scope = "payment:" + id,
    operation = key(c);
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const order = await one(db, "SELECT * FROM branch_orders WHERE id=?", id);
  if (!order) throw new Problem(404, "NOT_FOUND", "Pedido no encontrado.");
  const paymentFlag = {
    CASH: "payment_cash",
    BANK_QR: "payment_qr",
    BANK_TRANSFER: "payment_transfer",
  }[body.method];
  if (
    !(await one(
      db,
      `SELECT id FROM store_config WHERE id=1 AND ${paymentFlag}=1`,
    ))
  )
    throw new Problem(
      409,
      "PAYMENT_DISABLED",
      "Este medio de pago está deshabilitado.",
    );
  const statements = [
    guard(
      db,
      `EXISTS(SELECT 1 FROM store_config WHERE id=1 AND ${paymentFlag}=1 AND maintenance_mode=0)`,
    ),
    guard(
      db,
      "NOT EXISTS(SELECT 1 FROM payments WHERE order_id=?) AND EXISTS(SELECT 1 FROM branch_orders WHERE id=? AND status IN('CONFIRMED','READY','OUT_FOR_DELIVERY'))",
      id,
      id,
    ),
    sql(
      db,
      "INSERT INTO payments VALUES(?,?,?,?,?,?,?)",
      uid(),
      id,
      body.method,
      order.total,
      body.reference?.trim() || null,
      user.id,
      now(),
    ),
  ];
  if (body.method === "CASH" && order.total > 0) {
    const session = await openCash(db, user.id);
    statements.push(
      cashMovement(
        db,
        session.id,
        order.total,
        "PAYMENT",
        id,
        "Cobro " + order.code,
        user.id,
      ),
    );
  }
  const result = await atomic(
    db,
    scope,
    operation,
    body,
    { ok: true },
    statements,
    user,
    c.get("requestId"),
    id,
  );
  publishStoreEvent(db, {
    type: "order.updated",
    orderId: id,
    status: order.status,
  });
  return c.json(result);
});
