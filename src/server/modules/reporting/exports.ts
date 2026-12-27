import { activeBranch, branchContext } from "../../../runtime/branch";
import { Hono } from "hono";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { rows } from "../../core/db";

export const exportRoutes = new Hono<AppEnv>();

const exportQueries: Record<string, string> = {
  products:
    "SELECT p.name,v.sku,v.attributes,v.price,i.on_hand,i.reserved,i.avg_cost,i.branch_id FROM variants v JOIN products p ON p.id=v.product_id JOIN branch_inventory i ON i.variant_id=v.id",
  catalog: `SELECT p.name AS nombre,v.sku,v.attributes AS variante,p.id AS grupo,v.options_json AS opciones_json,
    printf('%d.%02d',v.price/100,v.price%100) AS precio_bs,
    CASE WHEN typeof(i.avg_cost)='integer' THEN printf('%d.%02d',i.avg_cost/100,i.avg_cost%100) END AS costo_promedio_bs,
    i.on_hand AS existencias_unidades,v.minimum AS minimo_unidades
    FROM variants v JOIN products p ON p.id=v.product_id JOIN branch_inventory i ON i.variant_id=v.id WHERE p.archived=0 AND v.active=1`,
  orders: "SELECT * FROM branch_orders",
  customers: "SELECT * FROM branch_customers",
  inventory: "SELECT * FROM branch_inventory_movements",
  expenses: "SELECT * FROM branch_expenses",
  payments:
    "SELECT p.*,o.branch_id FROM branch_payments p JOIN orders o ON o.id=p.order_id",
  returns:
    "SELECT r.*,o.branch_id FROM branch_returns r JOIN orders o ON o.id=r.order_id",
  refunds:
    "SELECT f.*,o.branch_id FROM branch_refunds f LEFT JOIN returns r ON r.id=f.return_id JOIN orders o ON o.id=COALESCE(f.order_id,r.order_id)",
  cash: "SELECT * FROM branch_cash_sessions",
  audit: "SELECT * FROM audit_logs",
};

exportRoutes.get("/exports/:resource", async (c) => {
  authorize(c.get("user"), "owner");
  const resource = c.req.param("resource");
  if (!Object.hasOwn(exportQueries, resource))
    throw new Problem(404, "NOT_FOUND", "Recurso no disponible.");
  const consolidated = c.req.query("consolidated") === "1";
  if (consolidated && resource === "catalog")
    throw new Problem(
      422,
      "BRANCH_REQUIRED",
      "El catálogo de importación corresponde a una sola sucursal.",
    );
  const branch = consolidated ? "*" : activeBranch();
  const csv = c.req.query("format") === "csv";
  const sort =
    resource === "products"
      ? ["sku", "branch_id"]
      : [resource === "catalog" ? "sku" : "id"];
  const encoder = new TextEncoder();
  const cell = (value: unknown) => {
    let text = value == null ? "" : String(value);
    if (
      /^[=+@\-\t\r]/.test(text) ||
      (["catalog", "products"].includes(resource) && text.startsWith("\x27"))
    )
      text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  // Keep a single consistent read transaction across pages. A slow or closed
  // client must not indefinitely pin the WAL or buffer the entire export.
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  async function write(text: string) {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        writer.write(encoder.encode(text)),
        new Promise<never>((_, reject) => {
          timeout = setTimeout(
            () => reject(new Error("Export timed out")),
            60000,
          );
        }),
      ]);
    } finally {
      clearTimeout(timeout);
    }
  }
  void branchContext
    .run(branch, () =>
      c.env.DB.withReadSnapshot(async (db) => {
        let cursor: string[] | null = null;
        let columns: string[] = [];
        for (;;) {
          const order = sort.join(",");
          const after = cursor
            ? "WHERE (" + order + ") > (" + sort.map(() => "?").join(",") + ")"
            : "";
          const page: Record<string, string>[] = await rows<Record<string, string>>(
            db,
            `SELECT * FROM (${exportQueries[resource]}) AS data ${after} ORDER BY ${order} LIMIT 200`,
            ...(cursor ?? []),
          );
          if (!cursor) {
            columns = page.length ? Object.keys(page[0]) : [];
            await write(
              csv ? "\uFEFF" + columns.map(cell).join(",") + "\r\n" : "[",
            );
          }
          if (page.length) {
            await write(
              csv
                ? page
                    .map((row) => columns.map((k) => cell(row[k])).join(","))
                    .join("\r\n") + "\r\n"
                : (cursor ? "," : "") +
                    page.map((row) => JSON.stringify(row)).join(","),
            );
            cursor = sort.map((key) => page[page.length - 1][key]);
          }
          if (page.length < 200) break;
        }
        if (!csv) await write("]");
      }),
    )
    .then(() => writer.close())
    .catch((error) => writer.abort(error).catch(() => {}));
  return new Response(readable, {
    headers: {
      "Content-Type": csv
        ? "text/csv; charset=utf-8"
        : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="microstore-${resource}${consolidated ? "-todas" : ""}.${csv ? "csv" : "json"}"`,
      "X-Export-Scope":
        resource === "audit" ? "global" : consolidated ? "all" : "branch",
      "X-Export-Version": "2",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
