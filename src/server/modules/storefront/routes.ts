import { Hono } from "hono";
import { z } from "zod";
import { priceInCents, readFilters } from "../../../shared/catalog";
import { foldSearch } from "../../../shared/product-search";
import { id, type AppEnv } from "../../core/contracts";
import { rows } from "../../core/db";
import { withOptions } from "../catalog";

export const storefrontRoutes = new Hono<AppEnv>();

function searchConditions(query: string) {
  const words = [...new Set(query.split(/\s+/).filter(Boolean))];
  const clauses = words.map(
    () =>
      "instr(search_fold(p.name || ' ' || COALESCE(c.name,'') || ' ' || p.description || ' ' || v.sku || ' ' || v.attributes), search_fold(?)) > 0",
  );
  return { words, clauses };
}

storefrontRoutes.get("/selection", async (c) => {
  const params = new URL(c.req.url).searchParams;
  const filters = readFilters(params);
  const featured = params.get("featured") === "1";
  const size = featured ? 8 : 24;
  const predicates = ["p.published=1", "p.archived=0", "v.active=1"];
  const parameters: unknown[] = [];
  if (filters.category) {
    predicates.push("p.category_id=?");
    parameters.push(filters.category);
  }
  const search = searchConditions(filters.q);
  predicates.push(...search.clauses);
  parameters.push(...search.words);
  const groups = new Map<string, string[]>();
  for (const option of filters.options) {
    const name = foldSearch(option.name);
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name)!.push(foldSearch(option.value));
  }
  for (const [name, values] of groups) {
    predicates.push(
      `EXISTS (SELECT 1 FROM json_each(v.options_json) o WHERE search_fold(o.value->>'name')=? AND search_fold(o.value->>'value') IN (${values.map(() => "?").join(",")}))`,
    );
    parameters.push(name, ...values);
  }
  for (const [field, op] of [
    ["min", ">="],
    ["max", "<="],
  ] as const) {
    const raw = params.get(field);
    if (!raw) continue;
    const cents = priceInCents(raw);
    if (cents === null)
      return c.json({ detail: "Ingresa un precio válido." }, 422);
    predicates.push("v.price" + op + "?");
    parameters.push(cents);
  }
  if (
    filters.min &&
    filters.max &&
    priceInCents(filters.min)! > priceInCents(filters.max)!
  )
    return c.json({ detail: "El precio mínimo supera al máximo." }, 422);
  const ordered = {
    name: "name COLLATE NOCASE",
    newest: "created_at DESC",
    price_asc: "price ASC",
    price_desc: "price DESC",
  };
  const order = featured ? ordered.newest : ordered[filters.sort];
  const eligible = `SELECT p.id AS product_id,p.name,p.description,p.category_id,p.created_at,p.image_key,c.name AS category,
    v.id AS variant_id,v.price,i.available AS units,
    row_number() OVER(PARTITION BY p.id ORDER BY (i.available>0) DESC,v.price,v.rowid) AS preference
    FROM products p JOIN variants v ON v.product_id=p.id
    JOIN catalog_availability i ON i.variant_id=v.id LEFT JOIN categories c ON c.id=p.category_id
    WHERE ${predicates.join(" AND ")}`;
  const group = `SELECT product_id,name,description,category_id,created_at,image_key,category,
    COUNT(*) AS variant_count,MAX(CASE WHEN preference=1 THEN variant_id END) AS preferred_variant,
    MAX(CASE WHEN preference=1 THEN price END) AS price,SUM(units) AS available
    FROM eligible GROUP BY product_id
    ${filters.stock === "available" ? "HAVING available>0" : filters.stock === "soldout" ? "HAVING available=0" : ""}`;
  // Return the count even for a bookmarked page beyond the last result.
  if (params.get("count_only") === "1") {
    const [result] = await rows(
      c.env.DB,
      `WITH eligible AS (${eligible}), grouped AS (${group})
      SELECT COUNT(*) AS total FROM grouped`,
      ...parameters,
    );
    return c.json({ total: result.total });
  }
  const results = await rows(
    c.env.DB,
    `WITH eligible AS (${eligible}), grouped AS (${group}), slice AS (
    SELECT * FROM grouped ORDER BY ${order},product_id LIMIT ? OFFSET ?)
    SELECT slice.*,counts.total FROM (SELECT COUNT(*) AS total FROM grouped) counts
    LEFT JOIN slice ON 1 ORDER BY ${order},product_id`,
    ...parameters,
    size,
    featured ? 0 : (filters.page - 1) * size,
  );
  const total = Number(results[0]?.total ?? 0);
  const items = results
    .filter((row) => row.product_id !== null)
    .map(({ total: _total, ...item }) => item);
  return c.json({
    items,
    total,
    has_more: !featured && filters.page * size < total,
  });
});

storefrontRoutes.get("/variant-filters", async (c) => {
  const category = c.req.query("category") ?? "";
  const search = searchConditions((c.req.query("q") ?? "").trim().slice(0, 100));
  const options = await rows(
    c.env.DB,
    `SELECT MIN(o.value->>'name') name,MIN(o.value->>'value') value
    FROM products p JOIN variants v ON v.product_id=p.id LEFT JOIN categories c ON c.id=p.category_id JOIN catalog_availability stock ON stock.variant_id=v.id JOIN json_each(v.options_json) o
    WHERE p.published=1 AND p.archived=0 AND v.active=1 AND (?='' OR p.category_id=?)
    ${search.clauses.length ? "AND " + search.clauses.join(" AND ") : ""}
    GROUP BY search_fold(o.value->>'name'), search_fold(o.value->>'value')
    ORDER BY name COLLATE NOCASE,value COLLATE NOCASE`,
    category,
    category,
    ...search.words,
  );
  return c.json(options);
});

storefrontRoutes.post("/availability", async (c) => {
  const variants = z
    .array(id)
    .min(1)
    .max(100)
    .parse(await c.req.json());
  const placeholders = variants.map(() => "?").join(",");
  return c.json(
    await rows(
      c.env.DB,
      `SELECT v.id,v.price,i.available AS available
    FROM variants v JOIN products p ON p.id=v.product_id JOIN catalog_availability i ON i.variant_id=v.id
    WHERE p.published=1 AND p.archived=0 AND v.active=1 AND v.id IN (${placeholders})`,
      ...variants,
    ),
  );
});

storefrontRoutes.get("/product/:id", async (c) => {
  const variants = await rows(
    c.env.DB,
    `SELECT v.id,p.id AS product_id,p.name,p.description,p.image_key,
    v.sku,v.attributes,v.options_json,v.price,p.counted,i.available AS available FROM products p
    JOIN variants v ON v.product_id=p.id JOIN catalog_availability i ON i.variant_id=v.id
    WHERE p.id=? AND p.published=1 AND p.archived=0 AND v.active=1 ORDER BY v.rowid`,
    c.req.param("id"),
  );
  return variants.length
    ? c.json(variants.map(withOptions))
    : c.json(
        { code: "NOT_FOUND", detail: "Este producto ya no está disponible." },
        404,
      );
});
