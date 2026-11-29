import { Hono } from "hono";
import { z } from "zod";
import {
  nextOrderStatuses,
  returnsFromDelivery,
} from "../../../shared/order-lifecycle";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { publishStoreEvent } from "../../core/events";
import {
  atomic,
  cashMovement,
  guard,
  hash,
  history,
  movement,
  now,
  one,
  openCash,
  replay,
  rows,
  saleMovement,
  sql,
  trackingToken,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows, searchWords } from "../../core/pagination";
import { explainStockConflict, type StockQuantity } from "./pricing";
import { settlementColumns } from "./settlement";

export const adminOrderRoutes = new Hono<AppEnv>();

const orderChannels = new Set(["ONLINE", "POS"]);
const orderStatuses = new Set([
  "PENDING_CONFIRMATION",
  "CONFIRMED",
  "READY",
  "OUT_FOR_DELIVERY",
  "FULFILLED",
  "CANCELLED",
]);

adminOrderRoutes.get("/admin/orders", async (c) => {
  authorize(c.get("user"), "sales");
  const predicates: string[] = [];
  const params: unknown[] = [];
  const channel = c.req.query("channel");
  if (channel && orderChannels.has(channel)) {
    predicates.push("o.channel=?");
    params.push(channel);
  }
  const status = c.req.query("status");
  if (status && orderStatuses.has(status)) {
    predicates.push("o.status=?");
    params.push(status);
  }
  for (const word of searchWords(c.req.query("q"))) {
    predicates.push(
      "instr(search_fold(o.code || ' ' || o.customer_name || ' ' || o.customer_phone), search_fold(?)) > 0",
    );
    params.push(word);
  }
  const where = predicates.length ? " WHERE " + predicates.join(" AND ") : "";
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT o.*,p.method,p.amount AS paid,${settlementColumns} FROM orders o LEFT JOIN payments p ON p.order_id=o.id${where} ORDER BY o.created_at DESC LIMIT 300`,
      ...params,
    ),
  );
});

adminOrderRoutes.get("/admin/orders/counts", async (c) => {
  authorize(c.get("user"), "sales");
  return c.json(
    await one(
      c.env.DB,
      `SELECT COUNT(*) AS "ALL",
        COALESCE(SUM(CASE WHEN status='PENDING_CONFIRMATION' THEN 1 ELSE 0 END), 0) AS PENDING_CONFIRMATION,
        COALESCE(SUM(CASE WHEN status='CONFIRMED' THEN 1 ELSE 0 END), 0) AS CONFIRMED,
        COALESCE(SUM(CASE WHEN status='READY' THEN 1 ELSE 0 END), 0) AS READY,
        COALESCE(SUM(CASE WHEN status='OUT_FOR_DELIVERY' THEN 1 ELSE 0 END), 0) AS OUT_FOR_DELIVERY,
        COALESCE(SUM(CASE WHEN status='FULFILLED' THEN 1 ELSE 0 END), 0) AS FULFILLED,
        COALESCE(SUM(CASE WHEN status='CANCELLED' THEN 1 ELSE 0 END), 0) AS CANCELLED
      FROM orders WHERE channel='ONLINE'`,
    ),
  );
});

adminOrderRoutes.get("/admin/orders/recent", async (c) => {
  authorize(c.get("user"), "sales");
  return c.json(
    await rows(
      c.env.DB,
      "SELECT id,code,customer_name,channel,status,total FROM orders ORDER BY created_at DESC,id DESC LIMIT 5",
    ),
  );
});

adminOrderRoutes.get("/admin/orders/:id", async (c) => {
  authorize(c.get("user"), "sales");
  const db = c.env.DB,
    id = c.req.param("id"),
    order = await one(db, "SELECT * FROM orders WHERE id=?", id);
  if (!order) throw new Problem(404, "NOT_FOUND", "Pedido no encontrado.");
  if (order.tracking_hash && c.env.TRACKING_SECRET) {
    const token = await trackingToken(id, c.env.TRACKING_SECRET);
    if ((await hash(token)) === order.tracking_hash)
      order.tracking_url = `${new URL(c.req.url).origin}/pedido/${token}`;
  }
  const items = await rows(
    db,
    "SELECT * FROM order_items WHERE order_id=?",
    id,
  );
  if (c.get("user").role === "SELLER") items.forEach((i) => delete i.unit_cost);
  return c.json({
    ...order,
    items,
    payment: await one(db, "SELECT * FROM payments WHERE order_id=?", id),
    history: await rows(
      db,
      "SELECT * FROM order_history WHERE order_id=? ORDER BY created_at",
      id,
    ),
    returns: await rows(
      db,
      "SELECT r.*,f.id AS refund_id,fd.reference AS refund_reference,fd.note AS refund_note FROM returns r LEFT JOIN refunds f ON f.return_id=r.id LEFT JOIN refund_details fd ON fd.refund_id=f.id WHERE r.order_id=?",
      id,
    ),
    cancellation_refund: await one(
      db,
      "SELECT f.id,f.amount,f.method,f.created_at,fd.reference,fd.note FROM refunds f LEFT JOIN refund_details fd ON fd.refund_id=f.id WHERE f.order_id=?",
      id,
    ),
  });
});

adminOrderRoutes.post("/admin/orders/:id/transition", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const body = z
      .object({
        status: z.string(),
        version: z.number().int(),
        reason: z.string().max(500).default(""),
        stock_returned: z.boolean().optional(),
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id"),
    operation = key(c),
    scope = "order-transition:" + id;
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const order = await one(db, "SELECT * FROM orders WHERE id=?", id);
  if (!order) throw new Problem(404, "NOT_FOUND", "Pedido no encontrado.");
  if (!nextOrderStatuses(order.status, order.delivery_type).includes(body.status))
    throw new Problem(
      409,
      "INVALID_TRANSITION",
      "Este cambio de estado no está permitido.",
    );
  if (body.status === "CANCELLED" && !body.reason.trim())
    throw new Problem(
      422,
      "REASON_REQUIRED",
      "Indica el motivo de la cancelación.",
    );
  if (returnsFromDelivery(order.status, body.status) && !body.stock_returned)
    throw new Problem(
      409,
      "STOCK_IN_TRANSIT",
      "Confirma la recepción de los productos en la tienda antes de cambiar el estado del reparto.",
    );
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM orders WHERE id=? AND version=? AND status=?)",
      id,
      body.version,
      order.status,
    ),
  ];
  if (body.status === "FULFILLED") {
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM payments WHERE order_id=? AND amount=?)",
        id,
        order.total,
      ),
    );
  }
  const items = await rows<StockQuantity & { id: string }>(
    db,
    "SELECT id,variant_id,quantity FROM order_items WHERE order_id=?",
    id,
  );
  for (const item of items) {
    if (body.status === "CONFIRMED")
      statements.push(
        guard(
          db,
          "EXISTS(SELECT 1 FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.active=1 AND p.archived=0)",
          item.variant_id,
        ),
        sql(
          db,
          "UPDATE inventory SET reserved=reserved+? WHERE variant_id=?",
          item.quantity,
          item.variant_id,
        ),
        movement(
          db,
          item.variant_id,
          0,
          item.quantity,
          "RESERVE",
          id,
          "Pedido confirmado",
          user.id,
        ),
      );
    if (body.status === "CANCELLED" && order.status !== "PENDING_CONFIRMATION")
      statements.push(
        sql(
          db,
          "UPDATE inventory SET reserved=reserved-? WHERE variant_id=?",
          item.quantity,
          item.variant_id,
        ),
        movement(
          db,
          item.variant_id,
          0,
          -item.quantity,
          "RELEASE",
          id,
          body.reason,
          user.id,
        ),
      );
    if (body.status === "FULFILLED")
      statements.push(
        sql(
          db,
          "UPDATE order_items SET unit_cost=(SELECT avg_cost FROM inventory WHERE variant_id=?) WHERE id=?",
          item.variant_id,
          item.id,
        ),
        sql(
          db,
          "UPDATE inventory SET on_hand=on_hand-?,reserved=reserved-? WHERE variant_id=?",
          item.quantity,
          item.quantity,
          item.variant_id,
        ),
        saleMovement(
          db,
          item.variant_id,
          item.quantity,
          item.quantity,
          id,
          user.id,
        ),
      );
  }
  statements.push(
    sql(
      db,
      "UPDATE orders SET status=?,version=version+1,fulfilled_at=CASE WHEN ?='FULFILLED' THEN ? ELSE fulfilled_at END WHERE id=?",
      body.status,
      body.status,
      now(),
      id,
    ),
    history(db, id, order.status, body.status, user.id, body.reason),
  );
  const result = await atomic(
    db,
    scope,
    operation,
    body,
    { ok: true, status: body.status },
    statements,
    user,
    c.get("requestId"),
    id,
  ).catch(async (error) => {
    if (
      body.status !== "CONFIRMED" ||
      !(error instanceof Problem) ||
      error.code !== "TRANSACTION_CONFLICT"
    )
      throw error;
    const latest = await one(
      db,
      "SELECT status,version FROM orders WHERE id=?",
      id,
    );
    if (
      !latest ||
      latest.status !== order.status ||
      latest.version !== body.version
    )
      throw new Problem(
        409,
        "ORDER_CHANGED",
        "El pedido cambió. Actualiza el detalle para ver su estado actual.",
      );
    return explainStockConflict(error, db, items, "reserve");
  });
  publishStoreEvent(db, {
    type: "order.updated",
    orderId: id,
    status: body.status,
  });
  return c.json(result);
});

adminOrderRoutes.post("/admin/orders/:id/payments", async (c) => {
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
  const order = await one(db, "SELECT * FROM orders WHERE id=?", id);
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
      "EXISTS(SELECT 1 FROM orders WHERE id=? AND status IN('CONFIRMED','READY','OUT_FOR_DELIVERY'))",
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
