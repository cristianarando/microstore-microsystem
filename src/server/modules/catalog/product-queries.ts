import { Hono } from "hono";
import { type AppEnv } from "../../core/contracts";
import { pageRows, searchWords } from "../../core/pagination";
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
  const filters = ["p.archived=?"];
  const values: (string | number)[] = [c.req.query("archived") === "1" ? 1 : 0];
  for (const [key, column] of [
    ["variant_id", "v.id"],
    ["category", "p.category_id"],
    ["product_id", "p.id"],
  ]) {
    const value = c.req.query(key);
    if (value) {
      filters.push(column + "=?");
      values.push(value);
    }
  }
  if (c.req.query("sellable") === "1")
    filters.push("v.active=1 AND i.offered=1");
  const held = c.req.query("held_id");
  if (held) {
    filters.push(
      "v.id IN (SELECT json_extract(j.value,'$.variant_id') FROM held_tickets t,json_each(t.items) j WHERE t.branch_id=active_branch() AND t.id=?)",
    );
    values.push(held);
  }
  for (const word of searchWords(c.req.query("q"))) {
    filters.push(
      "instr(search_fold(p.name||' '||v.sku||' '||v.attributes||' '||COALESCE(v.barcode,'')||' '||COALESCE(c.name,'')),search_fold(?))>0",
    );
    values.push(word);
  }
  const result = await pageRows(
    c,
    c.env.DB,
    productQuery +
      " WHERE " +
      filters.join(" AND ") +
      " ORDER BY p.created_at DESC",
    ...values,
  );
  if (c.get("user").role === "SELLER") result.forEach((i) => delete i.avg_cost);
  return c.json(result.map(withOptions));
});
