import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, one, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";

export const publicCategoryRoutes = new Hono<AppEnv>();
export const categoryRoutes = new Hono<AppEnv>();

publicCategoryRoutes.get("/categories", async (c) =>
  c.json(
    await rows(
      c.env.DB,
      `SELECT c.id,c.name,COUNT(p.id) AS count,MIN(p.image_key) AS image_key
       FROM categories c JOIN products p ON p.category_id=c.id AND p.published=1 AND p.archived=0
         AND EXISTS(SELECT 1 FROM variants v JOIN catalog_availability a ON a.variant_id=v.id WHERE v.product_id=p.id AND v.active=1)
       GROUP BY c.id ORDER BY c.name`,
    ),
  ),
);

categoryRoutes.get("/categories", async (c) =>
  c.json(
    await rows(
      c.env.DB,
      `SELECT c.id,c.name,COUNT(CASE WHEN p.archived=0 THEN 1 END) AS product_count
       FROM categories c
       LEFT JOIN products p ON p.category_id=c.id
       GROUP BY c.id
       ORDER BY c.name`,
    ),
  ),
);

categoryRoutes.post("/categories", async (c) => {
  authorize(c.get("user"), "inventory");
  const body = z.object({ name: text }).parse(await c.req.json()),
    id = uid();
  return c.json(
    await atomic(
      c.env.DB,
      "category",
      key(c),
      body,
      { id },
      [sql(c.env.DB, "INSERT INTO categories VALUES(?,?)", id, body.name)],
      c.get("user"),
      c.get("requestId"),
      id,
    ),
  );
});

categoryRoutes.patch("/categories/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const body = z.object({ name: text }).parse(await c.req.json()),
    id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "category-edit:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(c.env.DB, "EXISTS(SELECT 1 FROM categories WHERE id=?)", id),
        sql(c.env.DB, "UPDATE categories SET name=? WHERE id=?", body.name, id),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

categoryRoutes.delete("/categories/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const id = c.req.param("id"),
    detach = c.req.query("detach") === "1",
    db = c.env.DB;
  if (!(await one(db, "SELECT id FROM categories WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Categoría no encontrada.");
  if (
    !detach &&
    (await one(
      db,
      "SELECT id FROM products WHERE category_id=? AND archived=0 LIMIT 1",
      id,
    ))
  )
    throw new Problem(
      409,
      "CATEGORY_IN_USE",
      "Esta categoría tiene productos activos. Confirma quitarla de esos productos o reasígnalos antes de eliminarla.",
    );
  const statements = detach
    ? [
        guard(db, "EXISTS(SELECT 1 FROM categories WHERE id=?)", id),
        sql(
          db,
          "UPDATE products SET category_id=NULL,version=version+1 WHERE category_id=?",
          id,
        ),
        sql(db, "DELETE FROM categories WHERE id=?", id),
      ]
    : [
        guard(
          db,
          "EXISTS(SELECT 1 FROM categories WHERE id=?) AND NOT EXISTS(SELECT 1 FROM products WHERE category_id=? AND archived=0)",
          id,
          id,
        ),
        sql(
          db,
          "UPDATE products SET category_id=NULL,version=version+1 WHERE category_id=? AND archived=1",
          id,
        ),
        sql(db, "DELETE FROM categories WHERE id=?", id),
      ];
  return c.json(
    await atomic(
      db,
      "category-delete:" + id,
      key(c),
      { id, detach },
      { ok: true },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});
