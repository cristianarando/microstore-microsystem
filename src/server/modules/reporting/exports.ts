import { activeBranch, branchContext } from "../../../runtime/branch";
import { Hono } from "hono";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { rows } from "../../core/db";

export const exportRoutes = new Hono<AppEnv>();

const exportQueries: Record<string, string> = {
  products:
    "SELECT p.name,v.sku,v.attributes,v.price,i.on_hand,i.reserved,i.avg_cost FROM variants v JOIN products p ON p.id=v.product_id JOIN branch_inventory i ON i.variant_id=v.id",
  catalog: `SELECT p.name AS nombre,v.sku,v.attributes AS variante,p.id AS grupo,v.options_json AS opciones_json,
    printf('%d.%02d',v.price/100,v.price%100) AS precio_bs,
    CASE WHEN i.avg_cost IS NOT NULL THEN printf('%d.%02d',i.avg_cost/100,i.avg_cost%100) END AS costo_promedio_bs,
    i.on_hand AS existencias_unidades,v.minimum AS minimo_unidades
    FROM variants v JOIN products p ON p.id=v.product_id JOIN branch_inventory i ON i.variant_id=v.id WHERE p.archived=0 AND v.active=1`,
  orders: "SELECT * FROM branch_orders",
  customers: "SELECT * FROM branch_customers",
  inventory: "SELECT * FROM branch_inventory_movements",
  expenses: "SELECT * FROM branch_expenses",
  payments: "SELECT * FROM branch_payments",
  returns: "SELECT * FROM branch_returns",
  refunds: "SELECT * FROM branch_refunds",
  cash: "SELECT * FROM branch_cash_sessions",
  audit: "SELECT * FROM audit_logs",
};

exportRoutes.get("/exports/:resource", async (c) => {
  authorize(c.get("user"), "owner");
  const resource = c.req.param("resource");
  if (!Object.hasOwn(exportQueries, resource))
    throw new Problem(404, "NOT_FOUND", "Recurso no disponible.");
  const csv = c.req.query("format") === "csv",
    sort = ["catalog", "products"].includes(resource) ? "sku" : "id",
    encoder = new TextEncoder();
  let cursor: string | null = null,
    started = false,
    columns: string[] = [];
  const branch = activeBranch();
  const cell = (value: unknown) => {
    let text = value == null ? "" : String(value);
    if (
      /^[=+@\-\t\r]/.test(text) ||
      (resource === "catalog" && text.startsWith("\x27"))
    )
      text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const page = await branchContext.run(branch, () =>
          rows(
            c.env.DB,
            `SELECT * FROM (${exportQueries[resource]}) AS data ${cursor ? "WHERE " + sort + ">?" : ""} ORDER BY ${sort} LIMIT 200`,
            ...(cursor ? [cursor] : []),
          ),
        );
        if (!started) {
          columns = page.length ? Object.keys(page[0]) : [];
          controller.enqueue(
            encoder.encode(
              csv ? "\uFEFF" + columns.map(cell).join(",") + "\r\n" : "[",
            ),
          );
        }
        if (page.length) {
          const contents = csv
            ? page
                .map((row) => columns.map((k) => cell(row[k])).join(","))
                .join("\r\n") + "\r\n"
            : (started ? "," : "") +
              page.map((row) => JSON.stringify(row)).join(",");
          controller.enqueue(encoder.encode(contents));
          cursor = page[page.length - 1][sort];
        }
        started = true;
        if (page.length < 200) {
          if (!csv) controller.enqueue(encoder.encode("]"));
          controller.close();
        }
      } catch (error) {
        controller.error(error);
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": csv
        ? "text/csv; charset=utf-8"
        : "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="microstore-${resource}.${csv ? "csv" : "json"}"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
