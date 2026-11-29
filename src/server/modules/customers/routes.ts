import { Hono } from "hono";
import { authorize, type AppEnv } from "../../core/contracts";
import { pageRows, searchWords } from "../../core/pagination";

export const customerRoutes = new Hono<AppEnv>();

customerRoutes.get("/customers", async (c) => {
  authorize(c.get("user"), "sales");
  const words = searchWords(c.req.query("q"));
  const where = words.length
    ? " WHERE " +
      words
        .map(
          () =>
            "instr(search_fold(c.name || ' ' || c.phone), search_fold(?)) > 0",
        )
        .join(" AND ")
    : "";
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT c.*,COUNT(o.id) AS order_count,COALESCE(SUM(CASE WHEN o.status='FULFILLED' THEN o.total ELSE 0 END),0) AS sales FROM customers c LEFT JOIN orders o ON o.customer_id=c.id${where} GROUP BY c.id ORDER BY c.created_at DESC LIMIT 500`,
      ...words,
    ),
  );
});

customerRoutes.get("/customers/:id/orders", async (c) => {
  authorize(c.get("user"), "sales");
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      "SELECT id,code,status,total,created_at FROM orders WHERE customer_id=? ORDER BY created_at DESC",
      c.req.param("id"),
    ),
  );
});
