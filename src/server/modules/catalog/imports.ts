import type { Database, PreparedStatement } from "../../../runtime/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { maxProductVariants } from "../../../shared/variant-options";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, now, one, replay, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows } from "../../core/pagination";
import { productStatements } from "./products";
import { optionColumns, variantOptions } from "./variant-options";

export const catalogImportRoutes = new Hono<AppEnv>();

const csvSchema = z.object({
  rows: z
    .array(
      z.object({
        name: text,
        sku: text,
        attributes: text,
        options: variantOptions,
        product_group: text.optional(),
        price: cents,
        cost: cents.nullable(),
        initial_stock: z.number().int().min(0).max(100000),
        minimum: z.number().int().min(0).max(10000),
      }),
    )
    .min(1)
    .max(500),
});

type ImportRow = z.infer<typeof csvSchema>["rows"][number];

function groups(rows: ImportRow[]) {
  const grouped = new Map<string, ImportRow[]>();
  rows.forEach((row, index) => {
    const k = row.product_group ? "group:" + row.product_group : "row:" + index;
    const group = grouped.get(k);
    if (group) group.push(row);
    else grouped.set(k, [row]);
  });
  return [...grouped.values()];
}

async function validateImport(db: Database, body: unknown) {
  const parsed = csvSchema.safeParse(body);
  if (!parsed.success)
    return {
      valid: false,
      errors: parsed.error.issues.map(
        (i) => `Fila ${Number(i.path[1]) + 1}: ${i.message}`,
      ),
      rows: [],
      product_count: 0,
    };
  const seen = new Set<string>(),
    errors: string[] = [];
  for (const [index, row] of parsed.data.rows.entries()) {
    if (
      seen.has(row.sku) ||
      (await one(db, "SELECT id FROM variants WHERE sku=?", row.sku))
    )
      errors.push(`Fila ${index + 1}: SKU duplicado ${row.sku}`);
    seen.add(row.sku);
  }
  const products = groups(parsed.data.rows);
  for (const group of products) {
    const label = group[0].product_group;
    if (group.some((row) => row.name !== group[0].name))
      errors.push("Los nombres de producto del grupo " + label + " deben coincidir.");
    const descriptions = group.map((row) =>
      optionColumns(row.options, row.attributes),
    );
    if (
      new Set(descriptions.map((o) => o.key ?? o.label)).size < group.length ||
      new Set(descriptions.map((o) => o.label)).size < group.length
    )
      errors.push("Hay variantes repetidas en el grupo " + label + ".");
    if (group.length > maxProductVariants)
      errors.push("El grupo " + label + " supera las 100 variantes.");
  }
  return {
    valid: !errors.length,
    errors,
    rows: parsed.data.rows,
    product_count: products.length,
  };
}

catalogImportRoutes.post("/imports/products/preview", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(await validateImport(c.env.DB, await c.req.json()));
});

catalogImportRoutes.post("/imports/products/commit", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = await c.req.json(),
    validation = await validateImport(c.env.DB, body);
  const cached = await replay(c.env.DB, "import-products", key(c), body);
  if (cached) return c.json(cached);
  if (!validation.valid)
    throw new Problem(422, "IMPORT_INVALID", validation.errors.join("; "));
  const statements: PreparedStatement[] = [];
  for (const group of groups(validation.rows))
    statements.push(
      ...productStatements(
        c.env.DB,
        {
          name: group[0].name,
          description: "",
          category_id: null,
          published: true,
          variants: group,
        },
        user.id,
      ).statements,
    );
  const job = uid();
  statements.push(
    sql(
      c.env.DB,
      "INSERT INTO import_jobs VALUES(?,?,'COMPLETED',?,?)",
      job,
      validation.rows.length,
      user.id,
      now(),
    ),
  );
  return c.json(
    await atomic(
      c.env.DB,
      "import-products",
      key(c),
      body,
      { id: job, count: validation.rows.length },
      statements,
      user,
      c.get("requestId"),
      job,
    ),
  );
});

catalogImportRoutes.get("/imports/products/history", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      "SELECT j.*,u.name AS actor FROM import_jobs j JOIN users u ON u.id=j.actor_id ORDER BY created_at DESC LIMIT 100",
    ),
  );
});
