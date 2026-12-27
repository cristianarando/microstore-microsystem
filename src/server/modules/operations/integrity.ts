import type { QueryDatabase } from "../../../runtime/contracts";
import { saleCost, transferCost } from "../inventory/cost-review";
import { rows } from "../../core/db";

export const VERSION = "1.1.0";
export const SNAPSHOT_VERSION = "2";

export const backupTables = [
  "store_config",
  "branches",
  "users",
  "staff_branches",
  "categories",
  "products",
  "variants",
  "inventory",
  "suppliers",
  "customers",
  "delivery_zones",
  "cash_sessions",
  "orders",
  "order_items",
  "payments",
  "purchases",
  "purchase_items",
  "purchase_receipts",
  "returns",
  "refunds",
  "expenses",
  "cash_movements",
  "inventory_movements",
  "order_history",
  "audit_logs",
  "idempotency",
  "import_jobs",
  "account_security",
  "recovery_codes",
  "attachments",
  "refund_details",
  "held_tickets",
  "stock_counts",
  "transfers",
  "exchanges",
] as const;

export type BackupFile = {
  key: string;
  backup_key: string;
  checksum: string;
  size: number;
};
export type TablePart = BackupFile & {
  table: (typeof backupTables)[number];
  count: number;
};
export type Snapshot = {
  version: string;
  schema: Record<string, string[]>;
  created_at: string;
  source_installation: string;
  tables: Record<string, Record<string, any>[]>;
  media: (BackupFile & { plaintext?: { checksum: string; size: number } })[];
  parts?: TablePart[];
};

export function backupFiles(snapshot: Snapshot): BackupFile[] {
  return [...snapshot.media, ...(snapshot.parts ?? [])];
}

export function snapshotRows(snapshot: Snapshot) {
  return (
    backupTables.reduce(
      (sum, table) => sum + (snapshot.tables[table]?.length ?? 0),
      0,
    ) + (snapshot.parts ?? []).reduce((sum, part) => sum + part.count, 0)
  );
}

export const digest = async (buffer: ArrayBuffer) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

export async function schema(db: QueryDatabase) {
  const result: Record<string, string[]> = {};
  for (const table of backupTables)
    result[table] = (await rows(db, `PRAGMA table_info(${table})`)).map(
      (c) => c.name,
    );
  return Object.fromEntries(
    Object.entries(result).filter(([, columns]) => columns.length),
  );
}

export async function integrity(db: QueryDatabase) {
  const branched = (await rows(db, "PRAGMA table_info(inventory)")).some(
    (col) => col.name === "branch_id",
  );
  const fk = await rows(db, "PRAGMA foreign_key_check"),
    physical = await rows(
      db,
      "SELECT variant_id FROM inventory i WHERE on_hand<>COALESCE((SELECT SUM(delta) FROM inventory_movements m WHERE m.variant_id=i.variant_id" +
        (branched ? " AND m.branch_id=i.branch_id" : "") +
        "),0)",
    ),
    reservations = await rows(
      db,
      "SELECT variant_id FROM inventory i WHERE reserved<>COALESCE((SELECT SUM(oi.quantity) FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.variant_id=i.variant_id " +
        (branched ? "AND o.branch_id=i.branch_id AND oi.counted=1 " : "") +
        "AND o.status IN('CONFIRMED','READY','OUT_FOR_DELIVERY')),0)",
    ),
    cash = await rows(
      db,
      "SELECT id FROM cash_sessions s WHERE closed_at IS NOT NULL AND (typeof(expected)<>'integer' OR typeof(counted)<>'integer' OR typeof(difference)<>'integer' OR expected<>opening+COALESCE((SELECT SUM(amount) FROM cash_movements m WHERE m.session_id=s.id),0) OR difference<>counted-expected)",
    ),
    sqlite = await rows(db, "PRAGMA quick_check");
  // Historic fractional costs need accounting review. Preserve the ability to
  // back up and restore the original evidence independently of valuation.
  const hasTransfers =
    branched && (await rows(db, "PRAGMA table_info(transfers)")).length > 0;
  const costs = await rows(
    db,
    `SELECT 'inventory' AS source,COUNT(*) AS count FROM inventory
      WHERE avg_cost IS NOT NULL AND typeof(avg_cost)<>'integer'
    UNION ALL SELECT 'sales',COUNT(*) FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE i.unit_cost IS NOT NULL AND typeof(i.unit_cost)<>'integer'
      ${branched ? `AND typeof(${saleCost})<>'integer'` : ""}
    ${hasTransfers ? `UNION ALL SELECT 'transfers',COUNT(*) FROM transfers t WHERE t.unit_cost IS NOT NULL AND typeof(t.unit_cost)<>'integer' AND typeof(${transferCost})<>'integer'` : ""}`,
  );
  const costErrors = costs.reduce((sum, row) => sum + row.count, 0);
  const recoverable =
    !fk.length &&
    !physical.length &&
    !reservations.length &&
    !cash.length &&
    sqlite.every((r) => Object.values(r)[0] === "ok");
  return {
    ok: recoverable && costErrors === 0,
    recoverable,
    cost_errors: costErrors,
    costs: Object.fromEntries(costs.map((row) => [row.source, row.count])),
    foreign_key_errors: fk.length,
    physical_errors: physical.length,
    reservation_errors: reservations.length,
    cash_errors: cash.length,
  };
}
