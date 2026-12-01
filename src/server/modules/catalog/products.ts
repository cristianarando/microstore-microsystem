import { Hono } from "hono";
import { z } from "zod";
import { maxProductVariants } from "../../../shared/variant-options";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, movement, one, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { optionColumns, variantOptions } from "./variant-options";
import { variantSchema, productSchema, productStatements } from "./product-record";

export const productRoutes = new Hono<AppEnv>();

productRoutes.post("/products", async (c) => {
  authorize(c.get("user"), "finance");
  const body = productSchema.parse(await c.req.json()),
    { id, statements } = productStatements(c.env.DB, body, c.get("user").id);
  return c.json(
    await atomic(
      c.env.DB,
      "product-create",
      key(c),
      body,
      { id },
      statements,
      c.get("user"),
      c.get("requestId"),
      id,
    ),
    201,
  );
});

productRoutes.patch("/products/:id", async (c) => {
  authorize(c.get("user"), "finance");
  const body = z
      .object({
        name: text,
        description: z.string().max(3000),
        published: z.boolean(),
        category_id: z.string().nullable().optional(),
        version: z.number().int(),
        variants: z
          .array(
            z.object({
              id: text,
              sku: text,
              attributes: text,
              options: variantOptions,
              barcode: z.string().max(100).optional(),
              price: cents,
              minimum: z.number().int().min(0).max(10000),
              version: z.number().int(),
            }),
          )
          .min(1)
          .max(maxProductVariants),
      })
      .refine(
        (b) => {
          const options = b.variants.map((v) =>
            optionColumns(v.options, v.attributes),
          );
          return (
            new Set(b.variants.map((v) => v.sku)).size === b.variants.length &&
            new Set(options.map((o) => o.label)).size === options.length &&
            new Set(options.map((o) => o.key ?? o.label)).size === options.length
          );
        },
        "Los SKU y las variantes deben ser únicos.",
      )
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id");
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM products WHERE id=? AND version=?)",
      id,
      body.version,
    ),
    ...body.variants.map((v) =>
      guard(
        db,
        "EXISTS(SELECT 1 FROM variants WHERE id=? AND product_id=? AND version=?)",
        v.id,
        id,
        v.version,
      ),
    ),
    sql(
      db,
      "UPDATE products SET name=?,description=?,published=?,category_id=CASE WHEN ? THEN ? ELSE category_id END,version=version+1 WHERE id=?",
      body.name,
      body.description,
      body.published ? 1 : 0,
      body.category_id === undefined ? 0 : 1,
      body.category_id ?? null,
      id,
    ),
    sql(
      db,
      `UPDATE variants SET sku='__swap_'||id WHERE product_id=? AND id IN (${body.variants.map(() => "?").join(",")})`,
      id,
      ...body.variants.map((v) => v.id),
    ),
  ];
  for (const v of body.variants) {
    const options = optionColumns(v.options, v.attributes);
    statements.push(
      sql(
        db,
        `UPDATE variants SET price=?,minimum=?,sku=?,
         attributes=CASE WHEN ? OR options_json IS NULL THEN ? ELSE attributes END,
         options_json=CASE WHEN ? THEN ? ELSE options_json END,
         option_key=CASE WHEN ? THEN ? ELSE option_key END,barcode=?,version=version+1 WHERE id=?`,
        v.price,
        v.minimum,
        v.sku,
        v.options !== undefined ? 1 : 0,
        options.label,
        v.options !== undefined ? 1 : 0,
        options.json,
        v.options !== undefined ? 1 : 0,
        options.key,
        v.barcode?.trim() || null,
        v.id,
      ),
    );
  }
  return c.json(
    await atomic(
      db,
      "product-edit:" + id,
      key(c),
      body,
      { ok: true },
      statements,
      c.get("user"),
      c.get("requestId"),
      id,
    ),
  );
});

productRoutes.post("/products/:id/archive", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const id = c.req.param("id"),
    db = c.env.DB;
  if (!(await one(db, "SELECT id FROM products WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Producto no encontrado.");
  if (
    await one(
      db,
      "SELECT v.id FROM variants v JOIN inventory i ON i.variant_id=v.id WHERE v.product_id=? AND i.reserved>0 LIMIT 1",
      id,
    )
  )
    throw new Problem(
      409,
      "PRODUCT_RESERVED",
      "No puedes archivar un producto con unidades reservadas en pedidos activos.",
    );
  if (
    await one(
      db,
      "SELECT pi.id FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id JOIN variants v ON v.id=pi.variant_id WHERE v.product_id=? AND p.status IN('ORDERED','PARTIALLY_RECEIVED') AND pi.received<pi.quantity LIMIT 1",
      id,
    )
  )
    throw new Problem(
      409,
      "PRODUCT_IN_PURCHASE",
      "Recibe o cancela las compras pendientes de este producto antes de archivarlo.",
    );
  return c.json(
    await atomic(
      db,
      "product-archive:" + id,
      key(c),
      {},
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM products WHERE id=? AND archived=0) AND NOT EXISTS(SELECT 1 FROM variants v JOIN inventory i ON i.variant_id=v.id WHERE v.product_id=? AND i.reserved>0) AND NOT EXISTS(SELECT 1 FROM purchase_items pi JOIN purchases p ON p.id=pi.purchase_id JOIN variants v ON v.id=pi.variant_id WHERE v.product_id=? AND p.status IN('ORDERED','PARTIALLY_RECEIVED') AND pi.received<pi.quantity)",
          id,
          id,
          id,
        ),
        sql(
          db,
          "UPDATE products SET archived=1,published=0,version=version+1 WHERE id=?",
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

productRoutes.post("/products/:id/unarchive", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "product-unarchive:" + id,
      key(c),
      {},
      { ok: true },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM products WHERE id=? AND archived=1)",
          id,
        ),
        sql(
          c.env.DB,
          "UPDATE products SET archived=0,published=0,version=version+1 WHERE id=?",
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

productRoutes.post("/products/:id/variants", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = variantSchema
      .extend({ product_version: z.number().int() })
      .parse(await c.req.json()),
    id = uid(),
    productId = c.req.param("id"),
    db = c.env.DB;
  const options = optionColumns(body.options, body.attributes);
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM products WHERE id=? AND version=? AND archived=0) AND (SELECT COUNT(*) FROM variants WHERE product_id=?)<?",
      productId,
      body.product_version,
      productId,
      maxProductVariants,
    ),
    sql(
      db,
      "INSERT INTO variants(id,product_id,sku,attributes,barcode,price,minimum,options_json,option_key) VALUES(?,?,?,?,?,?,?,?,?)",
      id,
      productId,
      body.sku,
      options.label,
      body.barcode?.trim() || null,
      body.price,
      body.minimum,
      options.json,
      options.key,
    ),
    sql(
      db,
      "INSERT INTO inventory(branch_id,variant_id,on_hand,avg_cost) VALUES(active_branch(),?,?,?)",
      id,
      body.initial_stock,
      body.cost,
    ),
    sql(db, "UPDATE products SET version=version+1 WHERE id=?", productId),
  ];
  if (body.initial_stock)
    statements.push(
      movement(
        db,
        id,
        body.initial_stock,
        0,
        "INITIAL",
        id,
        "Stock inicial de nueva variante",
        user.id,
        body.cost,
      ),
    );
  return c.json(
    await atomic(
      db,
      "variant-add:" + productId,
      key(c),
      body,
      { id },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
    201,
  );
});

productRoutes.post("/variants/:id/status", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = z
      .object({ active: z.boolean(), version: z.number().int() })
      .parse(await c.req.json()),
    id = c.req.param("id"),
    db = c.env.DB;
  return c.json(
    await atomic(
      db,
      "variant-status:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM variants v WHERE v.id=? AND v.version=? AND (?=1 OR NOT EXISTS(SELECT 1 FROM inventory i WHERE i.variant_id=v.id AND reserved>0)))",
          id,
          body.version,
          body.active ? 1 : 0,
        ),
        sql(
          db,
          "UPDATE variants SET active=?,version=version+1 WHERE id=?",
          body.active ? 1 : 0,
          id,
        ),
        sql(
          db,
          "UPDATE products SET version=version+1 WHERE id=(SELECT product_id FROM variants WHERE id=?)",
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
