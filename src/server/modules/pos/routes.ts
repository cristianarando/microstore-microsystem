import { Hono } from "hono";
import { z } from "zod";
import { MAX_CART_LINES } from "../../../shared/cart-limits";
import {
  allocateDiscount,
  authorize,
  id as variantId,
  pos,
  Problem,
  type AppEnv,
} from "../../core/contracts";
import {
  atomic,
  cashMovement,
  guard,
  history,
  now,
  one,
  openCash,
  replay,
  rows,
  saleMovement,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { cartLines, explainStockConflict, orderCode } from "../orders";

export const posRoutes = new Hono<AppEnv>();

posRoutes.post("/pos/review", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const ids = z
    .array(variantId)
    .min(1)
    .max(MAX_CART_LINES)
    .parse(await c.req.json());
  const db = c.env.DB;
  const session = await openCash(db, user.id);
  const offers = await rows(
    db,
    `SELECT v.id,v.price,i.on_hand-i.reserved AS available
    FROM variants v JOIN products p ON p.id=v.product_id JOIN inventory i ON i.variant_id=v.id
    WHERE v.active=1 AND p.archived=0 AND v.id IN (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  const methods = await one(
    db,
    "SELECT payment_cash,payment_qr,payment_transfer FROM store_config WHERE id=1",
  );
  return c.json({ session_id: session.id, offers, methods });
});

posRoutes.post("/pos/checkout", async (c) => {
  const user = c.get("user");
  const expectedActor = c.req.header("X-Checkout-Actor");
  if (expectedActor && expectedActor !== user.id)
    throw new Problem(
      401,
      "CHECKOUT_ACTOR_CHANGED",
      "Cambió el usuario de caja. Vuelve a entrar con el vendedor que inició este cobro para verificarlo.",
    );
  authorize(user, "sales");
  const body = pos.parse(await c.req.json()),
    operation = key(c),
    scope = "pos:" + user.id,
    db = c.env.DB;
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const session = await openCash(db, user.id);
  if (body.session_id && body.session_id !== session.id)
    throw new Problem(
      409,
      "CASH_SHIFT_CHANGED",
      "Cambió tu sesión de caja. Revisa la venta antes de cobrar.",
    );
  const lines = await cartLines(db, body.items, "sell"),
    subtotal = lines.reduce((s, l) => s + l.price * l.quantity, 0);
  if (body.discount && !["OWNER", "ADMIN"].includes(user.role))
    throw new Problem(
      403,
      "DISCOUNT_FORBIDDEN",
      "Solo administración puede aplicar descuentos.",
    );
  if (body.discount > subtotal)
    throw new Problem(
      422,
      "DISCOUNT_INVALID",
      "El descuento supera el subtotal.",
    );
  const total = subtotal - body.discount;
  const lineNets = allocateDiscount(
    lines.map((l) => l.price * l.quantity),
    body.discount,
  );
  if (body.method === "CASH" && (body.received ?? 0) < total)
    throw new Problem(
      422,
      "INSUFFICIENT_CASH",
      "El efectivo recibido no cubre el total.",
    );
  if (body.method !== "CASH" && !body.verified)
    throw new Problem(
      422,
      "MANUAL_VERIFICATION_REQUIRED",
      "Verifica el abono en tu banca y confirma que recibiste el pago.",
    );
  const paymentFlag = {
    CASH: "payment_cash",
    BANK_QR: "payment_qr",
    BANK_TRANSFER: "payment_transfer",
  }[body.method];
  const paymentConfig = await one(
    db,
    `SELECT ${paymentFlag} AS enabled FROM store_config WHERE id=1`,
  );
  if (!paymentConfig?.enabled)
    throw new Problem(
      409,
      "PAYMENT_DISABLED",
      "Este medio de pago está deshabilitado.",
    );
  const id = uid(),
    code = orderCode(),
    time = now();
  const statements = [
    guard(
      db,
      `EXISTS(SELECT 1 FROM store_config WHERE id=1 AND ${paymentFlag}=1 AND maintenance_mode=0)`,
    ),
    guard(
      db,
      "EXISTS(SELECT 1 FROM cash_sessions WHERE id=? AND user_id=? AND closed_at IS NULL)",
      session.id,
      user.id,
    ),
    sql(
      db,
      "INSERT INTO orders(id,code,channel,status,delivery_type,total,discount,actor_id,created_at,fulfilled_at,cash_received) VALUES(?,?,'POS','FULFILLED','PICKUP',?,?,?,?,?,?)",
      id,
      code,
      total,
      body.discount,
      user.id,
      time,
      time,
      body.method === "CASH" ? (body.received ?? 0) : null,
    ),
  ];
  for (const [lineIndex, line] of lines.entries()) {
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.version=? AND v.active=1 AND p.archived=0)",
        line.id,
        line.version,
      ),
      sql(
        db,
        "INSERT INTO order_items(id,order_id,variant_id,name,sku,attributes,quantity,unit_price,line_discount,unit_cost) SELECT ?,?,?,?,?,?,?,?,?,avg_cost FROM inventory WHERE variant_id=?",
        uid(),
        id,
        line.id,
        line.name,
        line.sku,
        line.attributes,
        line.quantity,
        line.price,
        line.price * line.quantity - lineNets[lineIndex],
        line.id,
      ),
      sql(
        db,
        "UPDATE inventory SET on_hand=on_hand-? WHERE variant_id=?",
        line.quantity,
        line.id,
      ),
      saleMovement(db, line.id, line.quantity, 0, id, user.id),
    );
  }
  statements.push(
    sql(
      db,
      "INSERT INTO payments VALUES(?,?,?,?,?,?,?)",
      uid(),
      id,
      body.method,
      total,
      body.reference?.trim() || null,
      user.id,
      time,
    ),
    history(db, id, null, "FULFILLED", user.id),
  );
  if (body.method === "CASH" && total > 0)
    statements.push(
      cashMovement(db, session.id, total, "SALE", id, "Venta " + code, user.id),
    );
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      {
        id,
        code,
        total,
        change: body.method === "CASH" ? (body.received ?? 0) - total : 0,
      },
      statements,
      user,
      c.get("requestId"),
      id,
    ).catch((error) => explainStockConflict(error, db, body.items, "sell")),
    201,
  );
});
