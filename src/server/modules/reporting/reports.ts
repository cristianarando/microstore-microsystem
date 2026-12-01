import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { one, rows } from "../../core/db";

export const reportRoutes = new Hono<AppEnv>();

reportRoutes.get("/reports", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const db = c.env.DB;
  const start = z.iso
    .date()
    .parse(
      c.req.query("start") ??
        new Date().toLocaleDateString("en-CA", { timeZone: "America/La_Paz" }),
    );
  const end = z.iso.date().parse(c.req.query("end") ?? start);
  const from = new Date(start + "T00:00:00-04:00").toISOString(),
    to = new Date(
      new Date(end + "T00:00:00-04:00").getTime() + 86400000,
    ).toISOString();
  if (from >= to)
    throw new Problem(422, "DATE_RANGE", "Revisa el rango de fechas.");
  const totals = await one(
    db,
    `SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS sales, COALESCE(SUM(delivery_fee),0) AS delivery,
      COUNT(*) FILTER (WHERE channel='POS') AS pos_count, COALESCE(SUM(total) FILTER (WHERE channel='POS'),0) AS pos_sales
      FROM branch_orders WHERE status='FULFILLED' AND fulfilled_at>=? AND fulfilled_at<?`,
    from,
    to,
  );
  const costs = await one(
    db,
    "SELECT SUM(i.quantity*i.unit_cost) AS cogs,SUM(CASE WHEN i.unit_cost IS NULL THEN i.quantity ELSE 0 END) AS unknown_cost FROM order_items i JOIN branch_orders o ON o.id=i.order_id WHERE o.status='FULFILLED' AND o.fulfilled_at>=? AND o.fulfilled_at<?",
    from,
    to,
  );
  const returns = await one(
    db,
    "SELECT COALESCE(SUM(r.amount),0) AS returned,COALESCE(SUM(CASE WHEN r.restock=1 THEN r.quantity*i.unit_cost ELSE 0 END),0) AS returned_cogs,COALESCE(SUM(CASE WHEN i.unit_cost IS NULL THEN r.quantity ELSE 0 END),0) AS returned_unknown FROM branch_returns r JOIN order_items i ON i.id=r.item_id WHERE r.created_at>=? AND r.created_at<?",
    from,
    to,
  );
  const payments = await rows(
    db,
    "SELECT method,SUM(amount) AS amount FROM branch_payments WHERE confirmed_at>=? AND confirmed_at<? GROUP BY method",
    from,
    to,
  );
  const refunds = await rows(
    db,
    "SELECT method,SUM(amount) AS amount FROM branch_refunds WHERE created_at>=? AND created_at<? GROUP BY method",
    from,
    to,
  );
  const expenses = await one(
    db,
    "SELECT COALESCE(SUM(amount),0) AS amount FROM branch_expenses WHERE incurred_on>=? AND incurred_on<=?",
    start,
    end,
  );
  const pending = await one(
    db,
    "SELECT COUNT(*) AS count FROM branch_orders WHERE status='PENDING_CONFIRMATION'",
  );
  const low = await rows(
    db,
    "SELECT v.sku,p.name,i.on_hand,i.reserved,(i.on_hand-i.reserved) AS available,v.minimum FROM branch_inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE p.archived=0 AND v.active=1 AND i.counted=1 AND i.offered=1 AND i.on_hand-i.reserved<=v.minimum ORDER BY available LIMIT 100",
  );
  const lowCount = await one(
    db,
    "SELECT COUNT(*) AS count FROM branch_inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE p.archived=0 AND v.active=1 AND i.counted=1 AND i.offered=1 AND i.on_hand-i.reserved<=v.minimum",
  );
  const trend = await rows(
    db,
    "SELECT date(fulfilled_at,'-4 hours') AS day,SUM(total) AS amount FROM branch_orders WHERE status='FULFILLED' AND fulfilled_at>=? AND fulfilled_at<? GROUP BY day ORDER BY day",
    from,
    to,
  );
  const top = await rows(
    db,
    "SELECT i.name,i.sku,i.attributes,SUM(i.quantity-i.returned) AS units,SUM(i.quantity*i.unit_price-i.line_discount-CAST((i.quantity*i.unit_price-i.line_discount)*i.returned/i.quantity AS INTEGER)) AS amount FROM order_items i JOIN branch_orders o ON o.id=i.order_id WHERE o.status='FULFILLED' AND o.fulfilled_at>=? AND o.fulfilled_at<? GROUP BY i.variant_id HAVING units>0 ORDER BY units DESC LIMIT 5",
    from,
    to,
  );
  return c.json({
    start,
    end,
    ...totals,
    ...costs,
    ...returns,
    payments,
    refunds,
    expenses: expenses!.amount,
    pending: pending!.count,
    low,
    low_count: lowCount!.count,
    trend,
    top,
  });
});
