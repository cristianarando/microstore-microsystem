import { Hono } from "hono";
import { z } from "zod";
import { normalizeCustomerPhone } from "../../../shared/phone";
import { authorize, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, one, sql } from "../../core/db";
import { key } from "../../core/idempotency";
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
      `SELECT c.*,COUNT(o.id) AS order_count,COALESCE(SUM(CASE WHEN o.status='FULFILLED' THEN o.total ELSE 0 END),0) AS sales FROM branch_customers c LEFT JOIN branch_orders o ON o.customer_id=c.id${where} GROUP BY c.id ORDER BY c.created_at DESC LIMIT 500`,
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
      "SELECT id,code,status,total,created_at FROM branch_orders WHERE customer_id=? ORDER BY created_at DESC",
      c.req.param("id"),
    ),
  );
});

customerRoutes.patch("/customers/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const raw = z
      .object({
        name: text,
        phone: z.string().min(1).max(40),
      })
      .parse(await c.req.json()),
    id = c.req.param("id"),
    db = c.env.DB,
    phone = normalizeCustomerPhone(raw.phone);
  if (!phone)
    throw new Problem(
      422,
      "PHONE_INVALID",
      "Ingresa un celular boliviano válido.",
    );
  if (!(await one(db, "SELECT id FROM branch_customers WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Cliente no encontrado.");
  const duplicate = await one(
    db,
    "SELECT id FROM customers WHERE substr(phone,-8)=? AND name=? COLLATE NOCASE AND id<>?",
    phone.slice(-8),
    raw.name,
    id,
  );
  if (duplicate)
    throw new Problem(
      409,
      "CUSTOMER_DUPLICATE",
      "Ya existe otro cliente registrado con ese nombre y teléfono.",
    );
  const body = { name: raw.name, phone };
  return c.json(
    await atomic(
      db,
      "customer-edit:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(db, "EXISTS(SELECT 1 FROM customers WHERE id=?)", id),
        sql(
          db,
          "UPDATE customers SET name=?,phone=? WHERE id=?",
          body.name,
          body.phone,
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

customerRoutes.delete("/customers/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const id = c.req.param("id"),
    db = c.env.DB;
  if (!(await one(db, "SELECT id FROM branch_customers WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Cliente no encontrado.");
  if (
    await one(
      db,
      "SELECT id FROM branch_orders WHERE customer_id=? LIMIT 1",
      id,
    )
  )
    throw new Problem(
      409,
      "CUSTOMER_HAS_ORDERS",
      "Este cliente tiene pedidos registrados y no se puede eliminar.",
    );
  return c.json(
    await atomic(
      db,
      "customer-delete:" + id,
      key(c),
      { id },
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM customers WHERE id=?) AND NOT EXISTS(SELECT 1 FROM branch_orders WHERE customer_id=?)",
          id,
          id,
        ),
        sql(db, "DELETE FROM customers WHERE id=?", id),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
