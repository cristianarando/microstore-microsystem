import { reconcile } from "./reconciliation";
import { saleCost } from "../inventory/cost-review";
import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { activeBranch } from "../../../runtime/branch";
import { pageRows } from "../../core/pagination";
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
  if (["reconciliation", "shifts"].includes(c.req.query("view") ?? ""))
    return c.json(await reconcile(c, from, to));
  const low = await pageRows(
    c,
    db,
    `SELECT i.branch_id||':'||v.id AS id,i.branch_id,b.name AS branch_name,
    v.id AS variant_id,v.sku,v.attributes,p.name,i.on_hand,i.reserved,(i.on_hand-i.reserved) AS available,v.minimum
    FROM branch_inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id
    JOIN branches b ON b.id=i.branch_id
    WHERE b.active=1 AND p.archived=0 AND v.active=1 AND i.counted=1 AND i.offered=1 AND i.on_hand-i.reserved<=v.minimum
    ORDER BY available`,
  );
  // Only compute outstanding supply for this page, not the entire catalog.
  const supply = low.length
    ? await rows(
        db,
        `WITH target AS (
     SELECT json_extract(value,'$.branch_id') AS branch_id,json_extract(value,'$.variant_id') AS variant_id
     FROM json_each(?)
   ) SELECT t.*,
      COALESCE((SELECT SUM(quantity) FROM transfers x WHERE x.destination=t.branch_id AND x.variant_id=t.variant_id AND x.received_at IS NULL),0) AS transit,
      COALESCE((SELECT SUM(l.quantity-l.received) FROM purchase_items l JOIN purchases p ON p.id=l.purchase_id WHERE p.branch_id=t.branch_id AND l.variant_id=t.variant_id AND p.status IN ('ORDERED','PARTIALLY_RECEIVED')),0) AS ordered,
      COALESCE((SELECT SUM(l.quantity-l.returned) FROM order_items l JOIN orders o ON o.id=l.order_id WHERE o.branch_id=t.branch_id AND l.variant_id=t.variant_id AND o.status='FULFILLED' AND o.fulfilled_at>=?),0) AS sold_30d
    FROM target t`,
        JSON.stringify(
          low.map(({ branch_id, variant_id }) => ({ branch_id, variant_id })),
        ),
        new Date(Date.now() - 30 * 86400000).toISOString(),
      )
    : [];
  const incoming = new Map(
    supply.map((item) => [item.branch_id + ":" + item.variant_id, item]),
  );
  for (const item of low) {
    const values = incoming.get(item.id)!;
    Object.assign(item, values, {
      suggested: Math.max(
        0,
        item.minimum + 1 - item.available - values.transit - values.ordered,
      ),
    });
  }
  // Only a consolidated owner request can see stock in other branches.
  if (activeBranch() === "*" && low.some((row) => row.suggested > 0)) {
    const sources = await rows(
      db,
      `SELECT i.variant_id,i.branch_id,b.name,
      i.on_hand-i.reserved-v.minimum-1 AS surplus
      FROM inventory i JOIN branches b ON b.id=i.branch_id JOIN variants v ON v.id=i.variant_id
      WHERE i.variant_id IN (SELECT value FROM json_each(?)) AND b.active=1 AND i.offered=1
        AND i.available_today=1 AND i.on_hand-i.reserved>v.minimum+1
        AND (i.avg_cost IS NULL OR typeof(i.avg_cost)='integer')
      ORDER BY surplus DESC,i.branch_id`,
      JSON.stringify(
        low.filter((row) => row.suggested > 0).map((row) => row.variant_id),
      ),
    );
    for (const item of low) {
      if (!item.suggested) continue;
      const from = sources.find(
        (s) =>
          s.variant_id === item.variant_id && s.branch_id !== item.branch_id,
      );
      if (from)
        item.transfer_option = {
          origin: from.branch_id,
          name: from.name,
          quantity: Math.min(item.suggested, from.surplus),
        };
    }
  }
  if (c.req.query("view") === "low") return c.json(low);
  const lowCursor = c.res.headers.get("X-Next-Cursor");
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
    `SELECT SUM(i.quantity*(${saleCost})) AS cogs,SUM(CASE WHEN (${saleCost}) IS NULL THEN i.quantity ELSE 0 END) AS unknown_cost FROM order_items i JOIN branch_orders o ON o.id=i.order_id WHERE o.status='FULFILLED' AND o.fulfilled_at>=? AND o.fulfilled_at<?`,
    from,
    to,
  );
  const returns = await one(
    db,
    `SELECT COALESCE(SUM(r.amount),0) AS returned,COALESCE(SUM(CASE WHEN r.restock=1 THEN r.quantity*(${saleCost}) ELSE 0 END),0) AS returned_cogs,COALESCE(SUM(CASE WHEN (${saleCost}) IS NULL THEN r.quantity ELSE 0 END),0) AS returned_unknown FROM branch_returns r JOIN order_items i ON i.id=r.item_id JOIN orders o ON o.id=r.order_id WHERE r.created_at>=? AND r.created_at<?`,
    from,
    to,
  );
  const payments = await rows(
    db,
    // Selective date ranges benefit from the date index. The existing order
    // scope performs better for broad reports on the file-backed fixture.
    Date.parse(to) - Date.parse(from) > 31 * 86400000
      ? "SELECT method,SUM(amount) AS amount FROM branch_payments WHERE confirmed_at>=? AND confirmed_at<? GROUP BY method"
      : activeBranch() === "*"
        ? "SELECT method,SUM(amount) AS amount FROM payments WHERE confirmed_at>=? AND confirmed_at<? GROUP BY method"
        : "SELECT p.method,SUM(p.amount) AS amount FROM payments p JOIN orders o ON o.id=p.order_id WHERE p.confirmed_at>=? AND p.confirmed_at<? AND o.branch_id=active_branch() GROUP BY p.method",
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
  const lowCount = await one(
    db,
    "SELECT COUNT(*) AS count FROM branch_inventory i JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id JOIN branches b ON b.id=i.branch_id WHERE b.active=1 AND p.archived=0 AND v.active=1 AND i.counted=1 AND i.offered=1 AND i.on_hand-i.reserved<=v.minimum",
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
    low_cursor: lowCursor,
    trend,
    top,
  });
});
