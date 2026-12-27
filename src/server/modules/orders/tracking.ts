import type { QueryDatabase } from "../../../runtime/contracts";
import { one } from "../../core/db";

// Limit bearer-link lifetime independently of statutory record retention.
// Older installations must opt in before existing links can expire.
export async function trackingExpiry(
  db: QueryDatabase,
  days: number | undefined,
  order: Record<string, any>,
): Promise<string | null> {
  if (!days || !["FULFILLED", "CANCELLED"].includes(order.status)) return null;
  const closed =
    order.fulfilled_at ??
    (
      await one(
        db,
        "SELECT MAX(created_at) AS time FROM order_history WHERE order_id=? AND to_status=?",
        order.id,
        order.status,
      )
    )?.time ??
    order.created_at;
  const timestamp = Date.parse(closed);
  return new Date(
    Number.isFinite(timestamp) ? timestamp + days * 86400000 : 0,
  ).toISOString();
}
