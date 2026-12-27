import { Problem } from "../../core/contracts";
import { SNAPSHOT_VERSION, VERSION, type Snapshot } from "./integrity";

export function validateSnapshot(
  snapshot: Snapshot,
  currentSchema: Record<string, string[]>,
  expectedSource: string,
) {
  const beforeAuditBranch = {
    ...currentSchema,
    audit_logs: currentSchema.audit_logs.filter((col) => col !== "branch_id"),
  };
  const beforeBranches = Object.fromEntries(
    Object.entries(currentSchema)
      .filter(
        ([name]) =>
          ![
            "branches",
            "staff_branches",
            "held_tickets",
            "stock_counts",
            "transfers",
            "exchanges",
          ].includes(name),
      )
      .map(([name, cols]) => [
        name,
        cols
          .filter(
            (col) =>
              ![
                "branch_id",
                "counted",
                "offered",
                "available_today",
                "catalog_enabled",
                "orders_enabled",
                "pos_enabled",
              ].includes(col) ||
              (col === "counted" && name === "cash_sessions"),
          )
          .filter((col) => !(name === "orders" && col === "session_id")),
      ]),
  );
  const beforeLifecycle = {
    ...beforeBranches,
    suppliers: currentSchema.suppliers.filter((column) => column !== "active"),
  };
  const beforeMap = {
    ...beforeLifecycle,
    store_config: beforeBranches.store_config.filter(
      (column) => column !== "maps_url" && column !== "maps_embed",
    ),
  };
  const beforeTender = {
    ...beforeMap,
    orders: beforeBranches.orders.filter(
      (column) => column !== "cash_received",
    ),
  };
  const beforeOptions = {
    ...beforeTender,
    variants: beforeBranches.variants.filter(
      (column) => column !== "options_json" && column !== "option_key",
    ),
  };
  const beforeZones = {
    ...beforeOptions,
    orders: beforeTender.orders.filter(
      (column) =>
        column !== "delivery_zone_name" && column !== "delivery_zone_id",
    ),
  };
  const signature = (s: Record<string, string[]>) =>
    JSON.stringify(Object.entries(s).sort(([a], [b]) => a.localeCompare(b)));
  const suppliedSchema = signature(snapshot.schema);
  if (
    !["1.0.0", VERSION, SNAPSHOT_VERSION].includes(snapshot.version) ||
    snapshot.source_installation !== expectedSource ||
    ![
      currentSchema,
      beforeAuditBranch,
      beforeBranches,
      beforeLifecycle,
      beforeMap,
      beforeTender,
      beforeOptions,
      beforeZones,
    ].some((s) => suppliedSchema === signature(s))
  )
    throw new Problem(
      409,
      "RESTORE_SCHEMA",
      "El origen o la versión del respaldo no coincide con esta instalación.",
    );
}
