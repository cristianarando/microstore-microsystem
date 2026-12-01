import { Hono } from "hono";
import { type AppEnv } from "../../core/contracts";
import { pageRows } from "../../core/pagination";
import { withOptions } from "./variant-options";

export const publicProductRoutes = new Hono<AppEnv>();
export const productQueryRoutes = new Hono<AppEnv>();

const productColumns = `SELECT p.id AS product_id,p.created_at AS created_at,p.name,p.description,p.category_id,p.published,p.archived,p.version AS product_version,p.image_key,c.name AS category,v.*`;
const productTables = " FROM variants v JOIN products p ON p.id=v.product_id ";
const categoryJoin = " LEFT JOIN categories c ON c.id=p.category_id";
const productQuery =
  productColumns +
  ",p.counted,i.offered,i.available_today,i.on_hand,i.reserved,i.available,i.avg_cost" +
  productTables +
  "JOIN branch_inventory i ON i.variant_id=v.id" +
  categoryJoin;
const publicProductQuery =
  productColumns +
  ",i.available" +
  productTables +
  "JOIN catalog_availability i ON i.variant_id=v.id" +
  categoryJoin;

publicProductRoutes.get("/products", async (c) => {
  const search = (c.req.query("search") ?? "").slice(0, 100),
    category = c.req.query("category") ?? "";
  const result = await pageRows(
    c,
    c.env.DB,
    publicProductQuery +
      " WHERE p.published=1 AND p.archived=0 AND v.active=1 AND (p.name LIKE ? OR v.sku LIKE ?) AND (?='' OR p.category_id=?) ORDER BY p.name LIMIT 500",
    "%" + search + "%",
    "%" + search + "%",
    category,
    category,
  );
  return c.json(
    result.map(
      ({
        id,
        product_id,
        name,
        description,
        created_at,
        category_id,
        category,
        image_key,
        sku,
        attributes,
        options_json,
        price,
        available,
      }) =>
        withOptions({
          id,
          product_id,
          name,
          description,
          created_at,
          category_id,
          category,
          image_key,
          sku,
          attributes,
          options_json,
          price,
          available,
        }),
    ),
  );
});

productQueryRoutes.get("/products", async (c) => {
  const archived = c.req.query("archived") === "1" ? 1 : 0;
  const result = await pageRows(
    c,
    c.env.DB,
    productQuery + " WHERE p.archived=? ORDER BY p.created_at DESC LIMIT 1000",
    archived,
  );
  if (c.get("user").role === "SELLER") result.forEach((i) => delete i.avg_cost);
  return c.json(result.map(withOptions));
});
