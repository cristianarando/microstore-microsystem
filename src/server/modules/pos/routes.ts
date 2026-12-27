import { Hono } from "hono";
import { z } from "zod";
import { MAX_CART_LINES } from "../../../shared/cart-limits";
import { allocateDiscount, authorize, id as variantId, pos, Problem, type AppEnv } from "../../core/contracts";
import { atomic, cashMovement, guard, history, now, one, openCash, replay, rows, saleMovement, sql, uid } from "../../core/db";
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
  if (
    !(await one(db, "SELECT pos_enabled FROM store_config WHERE id=1"))
      ?.pos_enabled
  )
    throw new Problem(
      409,
      "POS_DISABLED",
      "El punto de venta está deshabilitado.",
    );
  const session = await openCash(db, user.id);
  const offers = await rows(
    db,
    `SELECT v.id,v.price,i.available AS available
    FROM variants v JOIN products p ON p.id=v.product_id JOIN branch_inventory i ON i.variant_id=v.id
    WHERE v.active=1 AND p.archived=0 AND v.id IN (${ids.map(() => "?").join(",")})`,
    ...ids,
  );
  const methods = await one(
    db,
    "SELECT payment_cash,payment_qr,payment_transfer FROM store_config WHERE id=1",
  );
  return c.json({ session_id: session.id, offers, methods });
});

// A status probe never submits a sale. Match the same cashier, request key,
// canonical checkout body and active branch before revealing a receipt code.
posRoutes.post("/pos/checkout/status", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  if (c.req.header("X-Checkout-Actor") !== user.id)
    throw new Problem(409, "CHECKOUT_ACTOR_CHANGED", "Vuelve con el vendedor que inició el cobro.");
  const body = pos.parse(await c.req.json());
  const saved = await replay(c.env.DB, "pos:" + user.id, key(c), body);
  if (!saved) return c.json({ recorded: false });
  const record = await one(c.env.DB, "SELECT code FROM branch_orders WHERE id=? AND actor_id=? AND channel='POS'", saved.id, user.id);
  if (!record)
    throw new Problem(409, "CHECKOUT_BRANCH", "Verifica el cobro en la sucursal original.");
  return c.json({ recorded: true, code: record.code });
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
  if (cached) {
    if (
      !(await one(
        db,
        "SELECT id FROM orders o WHERE id=? AND (?='OWNER' OR EXISTS(SELECT 1 FROM staff_branches WHERE branch_id=o.branch_id AND user_id=?))",
        cached.id,
        user.role,
        user.id,
      ))
    )
      throw new Problem(
        409,
        "CHECKOUT_BRANCH",
        "Verifica el cobro en la sucursal original.",
      );
    return c.json(cached);
  }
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
  const payments = body.payments ?? [
    {
      method: body.method,
      amount: total,
      reference: body.reference,
      verified: body.verified,
    },
  ];
  if (
    new Set(payments.map((p) => p.method)).size !== payments.length ||
    payments.reduce((sum, p) => sum + p.amount, 0) !== total
  )
    throw new Problem(
      422,
      "PAYMENT_TOTAL",
      "Los importes por medio deben sumar el total.",
    );
  const cash = payments.find((p) => p.method === "CASH");
  if (cash && (body.received ?? 0) < cash.amount)
    throw new Problem(
      422,
      "INSUFFICIENT_CASH",
      "El efectivo recibido no cubre la parte en efectivo.",
    );
  const config = await one(db, "SELECT * FROM store_config WHERE id=1");
  if (!config?.pos_enabled)
    throw new Problem(
      409,
      "POS_DISABLED",
      "El punto de venta está deshabilitado.",
    );
  const flags = {
    CASH: "payment_cash",
    BANK_QR: "payment_qr",
    BANK_TRANSFER: "payment_transfer",
  } as const;
  for (const p of payments) {
    if (!config[flags[p.method]])
      throw new Problem(
        409,
        "PAYMENT_DISABLED",
        "Este medio de pago está deshabilitado.",
      );
    if (p.method !== "CASH" && !p.verified)
      throw new Problem(
        422,
        "MANUAL_VERIFICATION_REQUIRED",
        "Verifica manualmente el abono bancario.",
      );
  }
  const id = uid(),
    code = orderCode(),
    time = now();
  const statements = [
    guard(
      db,
      `EXISTS(SELECT 1 FROM store_config WHERE id=1 AND pos_enabled=1 AND ${payments.map((p) => flags[p.method] + "=1").join(" AND ")} AND maintenance_mode=0)`,
    ),
    guard(
      db,
      "EXISTS(SELECT 1 FROM branch_cash_sessions WHERE id=? AND user_id=? AND closed_at IS NULL)",
      session.id,
      user.id,
    ),
    sql(
      db,
      "INSERT INTO orders(branch_id,id,code,channel,status,delivery_type,total,discount,actor_id,created_at,fulfilled_at,cash_received,session_id) VALUES(active_branch(),?,?,'POS','FULFILLED','PICKUP',?,?,?,?,?,?,?)",
      id,
      code,
      total,
      body.discount,
      user.id,
      time,
      time,
      cash ? (body.received ?? 0) : null,
      session.id,
    ),
  ];
  if (body.held_id)
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM held_tickets WHERE id=? AND branch_id=active_branch())",
        body.held_id,
      ),
      sql(
        db,
        "DELETE FROM held_tickets WHERE id=? AND branch_id=active_branch()",
        body.held_id,
      ),
    );
  if (body.customer_id)
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM branch_customers WHERE id=?)",
        body.customer_id,
      ),
      sql(
        db,
        "UPDATE orders SET customer_id=?,customer_name=(SELECT name FROM customers WHERE id=?),customer_phone=(SELECT phone FROM customers WHERE id=?) WHERE id=?",
        body.customer_id,
        body.customer_id,
        body.customer_id,
        id,
      ),
    );
  for (const [lineIndex, line] of lines.entries()) {
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM variants v JOIN products p ON p.id=v.product_id WHERE v.id=? AND v.version=? AND v.active=1 AND p.archived=0 AND p.version=? AND EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=v.id AND available>=?))",
        line.id,
        line.version,
        line.product_version,
        line.quantity,
      ),
      sql(
        db,
        "INSERT INTO order_items(id,order_id,variant_id,name,sku,attributes,quantity,unit_price,line_discount,unit_cost,counted) SELECT ?,?,?,?,?,?,?,?,?,avg_cost,counted FROM branch_inventory WHERE variant_id=?",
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
    );
    if (line.counted)
      statements.push(
        sql(
          db,
          "UPDATE inventory SET on_hand=on_hand-? WHERE variant_id=? AND branch_id=active_branch()",
          line.quantity,
          line.id,
        ),
        saleMovement(db, line.id, line.quantity, 0, id, user.id),
      );
  }
  for (const p of payments)
    statements.push(
      sql(
        db,
        "INSERT INTO payments VALUES(?,?,?,?,?,?,?)",
        uid(),
        id,
        p.method,
        p.amount,
        p.reference?.trim() || null,
        user.id,
        time,
      ),
    );
  statements.push(history(db, id, null, "FULFILLED", user.id));
  if (cash && cash.amount > 0)
    statements.push(
      cashMovement(
        db,
        session.id,
        cash.amount,
        "SALE",
        id,
        "Venta " + code,
        user.id,
      ),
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
        change: cash ? (body.received ?? 0) - cash.amount : 0,
        branch_id: session.branch_id,
        session_id: session.id,
        payments,
      },
      statements,
      user,
      c.get("requestId"),
      id,
    ).catch((error) => explainStockConflict(error, db, body.items, "sell")),
    201,
  );
});
