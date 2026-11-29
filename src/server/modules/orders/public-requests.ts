import { Hono } from "hono";
import { online, Problem, type AppEnv } from "../../core/contracts";
import { publishStoreEvent } from "../../core/events";
import {
  atomic,
  guard,
  hash,
  history,
  now,
  one,
  replay,
  rows,
  sql,
  trackingToken,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { rateLimit } from "../auth";
import { cartLines, explainStockConflict, orderCode } from "./pricing";
import { settlementColumns } from "./settlement";

export const publicOrderRoutes = new Hono<AppEnv>();

async function publicOrderResponse(c: any, result: any) {
  const token = await trackingToken(result.id, c.env.TRACKING_SECRET);
  const trackingUrl = `${new URL(c.req.url).origin}/pedido/${token}`;
  const config = await one(
    c.env.DB,
    "SELECT whatsapp FROM store_config WHERE id=1",
  );
  const message = `Hola, quiero coordinar mi solicitud ${result.code}. Total de referencia: Bs ${(result.total / 100).toFixed(2)}. ${result.delivery_type === "PICKUP" ? "Retiro en tienda" : "Delivery"}. Seguimiento: ${trackingUrl}`;
  return {
    ...result,
    tracking_url: trackingUrl,
    whatsapp_url: `https://wa.me/${config!.whatsapp}?text=${encodeURIComponent(message)}`,
    message,
  };
}

publicOrderRoutes.post("/orders", async (c) => {
  await rateLimit(c.env.DB, "checkout:" + c.env.CLIENT_IP, 20, 600);
  const body = online.parse(await c.req.json()),
    operation = key(c),
    db = c.env.DB,
    scope = "public-order";
  const existing = await replay(db, scope, operation, body);
  if (existing) return c.json(await publicOrderResponse(c, existing));
  const config = await one(db, "SELECT * FROM store_config WHERE id=1");
  if (!config || !/^591[67]\d{7}$/.test(config.whatsapp))
    throw new Problem(
      409,
      "STORE_NOT_READY",
      "La tienda aún no configuró su WhatsApp.",
    );
  if (
    (body.delivery_type === "PICKUP" && !config.pickup_enabled) ||
    (body.delivery_type === "DELIVERY" && !config.delivery_enabled)
  )
    throw new Problem(
      409,
      "DELIVERY_DISABLED",
      "La modalidad seleccionada no está habilitada.",
    );
  const lines = await cartLines(db, body.items, "request");
  let fee = 0;
  let zoneName: string | null = null;
  if (body.delivery_type === "DELIVERY") {
    const zone = await one(
      db,
      "SELECT * FROM delivery_zones WHERE id=? AND active=1",
      body.zone_id ?? "",
    );
    if (!zone || body.address.trim().length < 8)
      throw new Problem(
        422,
        "DELIVERY_INVALID",
        "Elige una zona y escribe una dirección completa.",
      );
    fee = zone.fee;
    zoneName = zone.name;
  }
  if (body.expected_fee !== undefined && body.expected_fee !== fee)
    throw new Problem(
      409,
      "DELIVERY_PRICE_CHANGED",
      "La tarifa de entrega cambió. Revisa la cotización actual antes de continuar.",
    );
  const total = lines.reduce((sum, l) => sum + l.price * l.quantity, fee),
    id = uid(),
    code = orderCode(),
    token = await trackingToken(id, c.env.TRACKING_SECRET),
    customer = uid(),
    localPhone = body.customer.phone.slice(-8),
    time = now();
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM store_config WHERE id=1 AND version=?)",
      config.version,
    ),
    sql(
      db,
      "INSERT INTO customers SELECT ?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM customers WHERE substr(phone,-8)=? AND name=? COLLATE NOCASE)",
      customer,
      body.customer.name,
      body.customer.phone,
      time,
      localPhone,
      body.customer.name,
    ),
    ...(zoneName !== null
      ? [
          guard(
            db,
            "EXISTS(SELECT 1 FROM delivery_zones WHERE id=? AND active=1 AND name=? AND fee=?)",
            body.zone_id,
            zoneName,
            fee,
          ),
        ]
      : []),
    sql(
      db,
      "INSERT INTO orders(id,code,channel,status,customer_id,customer_name,customer_phone,delivery_type,address,delivery_fee,total,tracking_hash,tracking_url,notes,created_at,delivery_zone_id,delivery_zone_name) VALUES(?,?,'ONLINE','PENDING_CONFIRMATION',(SELECT id FROM customers WHERE substr(phone,-8)=? AND name=? COLLATE NOCASE ORDER BY created_at,id LIMIT 1),?,?,?,?,?,?,?,?,?,?,?,?)",
      id,
      code,
      localPhone,
      body.customer.name,
      body.customer.name,
      body.customer.phone,
      body.delivery_type,
      body.delivery_type === "DELIVERY" ? body.address : "",
      fee,
      total,
      await hash(token),
      null,
      body.notes,
      time,
      zoneName !== null ? body.zone_id : null,
      zoneName,
    ),
  ];
  for (const line of lines) {
    statements.push(
      guard(
        db,
        "EXISTS(SELECT 1 FROM variants v JOIN products p ON p.id=v.product_id JOIN inventory i ON i.variant_id=v.id WHERE v.id=? AND v.version=? AND v.price=? AND v.active=1 AND p.published=1 AND p.archived=0 AND i.on_hand-i.reserved>=?)",
        line.id,
        line.version,
        line.price,
        line.quantity,
      ),
      sql(
        db,
        "INSERT INTO order_items(id,order_id,variant_id,name,sku,attributes,quantity,unit_price) VALUES(?,?,?,?,?,?,?,?)",
        uid(),
        id,
        line.id,
        line.name,
        line.sku,
        line.attributes,
        line.quantity,
        line.price,
      ),
    );
  }
  statements.push(history(db, id, null, "PENDING_CONFIRMATION", null));
  const result = {
    id,
    code,
    status: "PENDING_CONFIRMATION",
    total,
    delivery_type: body.delivery_type,
  };
  const persisted = await atomic(
    db,
    scope,
    operation,
    body,
    result,
    statements,
    null,
    c.get("requestId"),
    id,
  ).catch((error) => explainStockConflict(error, db, body.items, "request"));
  if (persisted.id === id) {
    publishStoreEvent(db, {
      type: "order.created",
      order: {
        id: persisted.id,
        code: persisted.code,
        customer_name: body.customer.name,
        total: persisted.total,
        delivery_type: persisted.delivery_type,
        created_at: time,
      },
    });
  }
  return c.json(await publicOrderResponse(c, persisted), 201);
});

publicOrderRoutes.get("/track/:token", async (c) => {
  await rateLimit(c.env.DB, "track:" + c.env.CLIENT_IP, 120, 600);
  const rawToken = c.req.param("token");
  const order = await one(
    c.env.DB,
    `SELECT o.id,o.code,o.status,o.total,o.delivery_type,o.delivery_fee,o.delivery_zone_name,o.created_at,
      CASE WHEN o.status='PENDING_CONFIRMATION' THEN (
        SELECT json_group_array(l.name || ' · ' || COALESCE(NULLIF(l.attributes,''),l.sku)) FROM order_items l
        JOIN inventory i ON i.variant_id=l.variant_id JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id
        WHERE l.order_id=o.id AND (l.quantity>i.on_hand-i.reserved OR v.active=0 OR p.archived=1)
      ) ELSE '[]' END AS unavailable_items,
      EXISTS(SELECT 1 FROM payments WHERE order_id=o.id AND amount=o.total) AS paid,
      COALESCE((SELECT SUM(quantity) FROM returns WHERE order_id=o.id),0) AS returned_units,
      ${settlementColumns} FROM orders o WHERE o.tracking_hash=?`,
    await hash(rawToken),
  );
  if (!order)
    throw new Problem(404, "NOT_FOUND", "No encontramos esta solicitud.");
  const items = await rows(
    c.env.DB,
    "SELECT id,name,sku,attributes,quantity,unit_price,line_discount,returned FROM order_items WHERE order_id=? ORDER BY id",
    order.id,
  );
  const subtotal = items.reduce(
    (sum, item) => sum + item.unit_price * item.quantity - item.line_discount,
    0,
  );
  const config = await one(
    c.env.DB,
    "SELECT whatsapp FROM store_config WHERE id=1",
  );
  const origin = new URL(c.req.url).origin;
  const trackingUrl = `${origin}/pedido/${rawToken}`;
  const whatsappUrl =
    config && /^591[67]\d{7}$/.test(config.whatsapp)
      ? `https://wa.me/${config.whatsapp}?text=${encodeURIComponent(
          `Hola, quiero consultar mi solicitud ${order.code}. Total de referencia: Bs ${(order.total / 100).toFixed(2)}. ${order.delivery_type === "PICKUP" ? "Retiro en tienda" : "Delivery"}. Seguimiento: ${trackingUrl}`,
        )}`
      : null;
  const { id: _internalId, ...publicOrder } = order;
  return c.json({
    ...publicOrder,
    items,
    subtotal,
    whatsapp_url: whatsappUrl,
    paid: !!order.paid,
    unavailable_items: JSON.parse(order.unavailable_items),
  });
});

publicOrderRoutes.post("/quote", async (c) => {
  await rateLimit(c.env.DB, "quote:" + c.env.CLIENT_IP, 120, 600);
  const body = online
      .pick({ items: true, delivery_type: true, zone_id: true })
      .parse(await c.req.json()),
    config = await one(c.env.DB, "SELECT * FROM store_config WHERE id=1");
  if (!config || config.maintenance_mode)
    throw new Problem(
      409,
      "STORE_UNAVAILABLE",
      "La tienda no está recibiendo solicitudes en este momento.",
    );
  if (
    (body.delivery_type === "PICKUP" && !config.pickup_enabled) ||
    (body.delivery_type === "DELIVERY" && !config.delivery_enabled)
  )
    throw new Problem(
      409,
      "DELIVERY_DISABLED",
      "Esta modalidad no está habilitada.",
    );
  if (!/^591[67]\d{7}$/.test(config.whatsapp))
    throw new Problem(
      409,
      "STORE_NOT_READY",
      "La tienda aún no configuró su WhatsApp.",
    );
  const lines = await cartLines(c.env.DB, body.items, "quote");
  let fee = 0;
  if (body.delivery_type === "DELIVERY") {
    const zone = await one(
      c.env.DB,
      "SELECT fee FROM delivery_zones WHERE id=? AND active=1",
      body.zone_id ?? "",
    );
    if (!zone)
      throw new Problem(
        422,
        "DELIVERY_INVALID",
        "Selecciona una zona habilitada.",
      );
    fee = zone.fee;
  }
  const subtotal = lines.reduce(
    (sum, line) => sum + line.price * line.quantity,
    0,
  );
  return c.json({
    subtotal,
    delivery_fee: fee,
    total: subtotal + fee,
    currency: "BOB",
  });
});
