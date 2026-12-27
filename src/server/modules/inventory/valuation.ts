import type { Database } from "../../../runtime/contracts";
import { guard, sql } from "../../core/db";
import { Problem } from "../../core/contracts";

// SQLite binds JS numbers as REAL. Cast validated inputs before multiplication
// so the weighted numerator stays exact even above Number.MAX_SAFE_INTEGER.
// At most 1e9 units at 1e8 cents each fit in signed 64-bit arithmetic.
export function receiveStock(
  db: Database,
  variant: string,
  quantity: number,
  cost: number | null,
) {
  if (
    !Number.isSafeInteger(quantity) ||
    quantity <= 0 ||
    quantity > 1_000_000_000 ||
    (cost !== null &&
      (!Number.isSafeInteger(cost) || cost < 0 || cost > 100_000_000))
  )
    throw new Problem(
      409,
      "COST_INVALID",
      "Revisa la cantidad y el costo en centavos de la recepción.",
    );
  return [
    guard(
      db,
      `EXISTS (SELECT 1 FROM branch_inventory WHERE variant_id=?
      AND on_hand<=1000000000-? AND (on_hand=0 OR avg_cost IS NULL OR
        (typeof(avg_cost)='integer' AND avg_cost BETWEEN 0 AND 100000000)))`,
      variant,
      quantity,
    ),
    sql(
      db,
      `UPDATE inventory AS i SET
      avg_cost=CASE WHEN on_hand=0 THEN r.cost
        WHEN avg_cost IS NULL OR r.cost IS NULL THEN NULL
        ELSE (2*(on_hand*avg_cost+r.qty*r.cost)+on_hand+r.qty)/(2*(on_hand+r.qty)) END,
      on_hand=on_hand+r.qty
      FROM (SELECT CAST(? AS INTEGER) AS qty, CAST(? AS INTEGER) AS cost) r
      WHERE i.variant_id=? AND i.branch_id=active_branch()`,
      quantity,
      cost,
      variant,
    ),
  ];
}
