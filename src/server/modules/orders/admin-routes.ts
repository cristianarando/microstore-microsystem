import { Hono } from "hono";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { hash, one, rows, trackingToken } from "../../core/db";
import { pageRows, searchWords } from "../../core/pagination";
import { trackingExpiry } from "./tracking";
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
      `SELECT o.*,p.method,p.amount AS paid,${settlementColumns} FROM branch_orders o LEFT JOIN (SELECT order_id,CASE WHEN COUNT(*)=1 THEN MIN(method) ELSE 'MIXED' END AS method,SUM(amount) AS amount FROM branch_payments GROUP BY order_id) p ON p.order_id=o.id${where} ORDER BY o.created_at DESC LIMIT 300`,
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
      FROM branch_orders WHERE channel='ONLINE'`,
    ),
  );
});

adminOrderRoutes.get("/admin/orders/recent", async (c) => {
  authorize(c.get("user"), "sales");
  return c.json(
    await rows(
      c.env.DB,
      "SELECT id,code,customer_name,channel,status,total FROM branch_orders ORDER BY created_at DESC,id DESC LIMIT 5",
    ),
  );
});

adminOrderRoutes.get("/admin/orders/:id", async (c) => {
  authorize(c.get("user"), "sales");
  const db = c.env.DB,
    id = c.req.param("id"),
    order = await one(
      db,
      "SELECT o.*,b.name AS branch_name,b.address AS branch_address FROM branch_orders o JOIN branches b ON b.id=o.branch_id WHERE o.id=?",
      id,
    );
  if (!order) throw new Problem(404, "NOT_FOUND", "Pedido no encontrado.");
  const expires = order.channel==="ONLINE" ? await trackingExpiry(db,c.env.TRACKING_RETENTION_DAYS,order) : null;
  if (expires && Date.parse(expires)<=Date.now()) order.tracking_url=null;
  else if (order.tracking_hash && c.env.TRACKING_SECRET) {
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
    exchange: await one(
      db,
      "SELECT x.credit,r.order_id AS original_id,o.code AS original_code FROM exchanges x JOIN returns r ON r.id=x.return_id JOIN branch_orders o ON o.id=r.order_id WHERE x.new_order_id=?",
      id,
    ),
    payments: await rows(
      db,
      "SELECT * FROM branch_payments WHERE order_id=? ORDER BY method",
      id,
    ),
    payment: await one(
      db,
      "SELECT * FROM branch_payments WHERE order_id=?",
      id,
    ),
    history: await rows(
      db,
      "SELECT * FROM order_history WHERE order_id=? ORDER BY created_at",
      id,
    ),
    returns: await rows(
      db,
      "SELECT r.*,x.new_order_id AS replacement_id,replacement.code AS replacement_code,f.id AS refund_id,fd.reference AS refund_reference,fd.note AS refund_note FROM branch_returns r LEFT JOIN exchanges x ON x.return_id=r.id LEFT JOIN branch_orders replacement ON replacement.id=x.new_order_id LEFT JOIN branch_refunds f ON f.return_id=r.id LEFT JOIN refund_details fd ON fd.refund_id=f.id WHERE r.order_id=?",
      id,
    ),
    cancellation_refund: await one(
      db,
      "SELECT f.id,f.amount,f.method,f.created_at,fd.reference,fd.note FROM branch_refunds f LEFT JOIN refund_details fd ON fd.refund_id=f.id WHERE f.order_id=?",
      id,
    ),
  });
});
