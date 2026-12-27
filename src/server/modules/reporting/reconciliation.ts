import type { Context } from "hono";
import { activeBranch } from "../../../runtime/branch";
import { Problem, id, type AppEnv } from "../../core/contracts";
import { pageRows } from "../../core/pagination";
import { saleCost } from "../inventory/cost-review";
import { settlementColumns } from "../orders/settlement";

export async function reconcile(c: Context<AppEnv>, from: string, to: string) {
  if (activeBranch() === "*")
    throw new Problem(
      422,
      "BRANCH_REQUIRED",
      "Selecciona una sucursal para conciliar sus operaciones.",
    );
  if (c.req.query("view") === "shifts") {
    return pageRows(
      c,
      c.env.DB,
      `SELECT s.id,s.register_name,s.opened_at,s.closed_at,s.counted,s.expected,
      s.difference,u.name AS cashier,s.opening+COALESCE((SELECT SUM(m.amount) FROM cash_movements m WHERE m.session_id=s.id),0) AS ledger
      FROM branch_cash_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.opened_at<? AND (s.closed_at IS NULL OR s.closed_at>=?) ORDER BY opened_at DESC`,
      to,
      from,
    );
  }
  const shift = id.optional().parse(c.req.query("session"));
  // The session identifies the originating register, not a later refund drawer.
  const orders = await pageRows(
    c,
    c.env.DB,
    `SELECT o.id,o.code,o.created_at,o.status,o.total,o.channel,o.session_id,
    COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id=o.id),0) AS collected,
    (SELECT COALESCE(SUM(i.quantity),0) FROM order_items i WHERE i.order_id=o.id AND i.counted=1 AND o.status IN('CONFIRMED','READY','OUT_FOR_DELIVERY')) AS reserved,
    (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id AND o.status='FULFILLED' AND i.unit_cost IS NULL) AS unknown_costs,
    (SELECT COUNT(*) FROM order_items i WHERE i.order_id=o.id AND i.unit_cost IS NOT NULL AND (${saleCost}) IS NULL) AS invalid_costs,
    ${settlementColumns}
    FROM branch_orders o WHERE o.created_at>=? AND o.created_at<?
    ${shift ? "AND o.session_id=?" : ""} ORDER BY created_at DESC`,
    from,
    to,
    ...(shift ? [shift] : []),
  );
  return orders.map((row) => ({
    ...row,
    sale_difference:
      row.status === "FULFILLED"
        ? row.total - row.collected - (row.applied_credit ?? 0)
        : null,
    refund_difference:
      (row.status === "CANCELLED" ? row.collected : row.returned_amount) -
      row.refunded_amount -
      row.exchange_credit,
  }));
}
