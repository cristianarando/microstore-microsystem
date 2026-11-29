import { Hono } from "hono";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { rows } from "../../core/db";

export const exportRoutes = new Hono<AppEnv>();

const exportQueries: Record<string, string> = {
  products:
    "SELECT p.name,v.sku,v.attributes,v.price,i.on_hand,i.reserved,i.avg_cost FROM variants v JOIN products p ON p.id=v.product_id JOIN inventory i ON i.variant_id=v.id",
  orders: "SELECT * FROM orders",
  customers: "SELECT * FROM customers",
  inventory: "SELECT * FROM inventory_movements",
  expenses: "SELECT * FROM expenses",
  payments: "SELECT * FROM payments",
  returns: "SELECT * FROM returns",
  refunds: "SELECT * FROM refunds",
  cash: "SELECT * FROM cash_sessions",
  audit: "SELECT * FROM audit_logs",
};

exportRoutes.get("/exports/:resource", async (c) => {
  authorize(c.get("user"), "owner");
  const resource = c.req.param("resource");
  if (!Object.hasOwn(exportQueries, resource))
    throw new Problem(404, "NOT_FOUND", "Recurso no disponible.");
  const csv = c.req.query("format") === "csv",
    sort = resource === "products" ? "sku" : "id",
    encoder = new TextEncoder();
  let cursor: string | null = null,
    started = false,
    columns: string[] = [];
  const cell = (value: unknown) => {
    let text = value == null ? "" : String(value);
    if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"', '""') + '"';
  };
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const page = await rows(
          c.env.DB,
          `SELECT * FROM (${exportQueries[resource]}) AS data ${cursor ? "WHERE " + sort + ">?" : ""} ORDER BY ${sort} LIMIT 200`,
          ...(cursor ? [cursor] : []),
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
