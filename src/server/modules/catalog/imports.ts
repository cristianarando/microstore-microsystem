import type { Database, PreparedStatement } from "../../../runtime/contracts";
import { Hono } from "hono";
import { z } from "zod";
import { maxProductVariants } from "../../../shared/variant-options";
import {
  authorize,
  cents,
  Problem,
  text,
  type AppEnv,
} from "../../core/contracts";
import { atomic, guard, now, one, replay, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows } from "../../core/pagination";
import { productStatements } from "./product-record";
import { optionColumns, variantOptions } from "./variant-options";

export const catalogImportRoutes = new Hono<AppEnv>();

const csvSchema = z.object({
  mode: z.literal("create").optional(),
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

function validationMessage(issue: z.core.$ZodIssue) {
  const row = issue.path[1],
    field = String(issue.path[2] ?? "");
  const fields: Record<string, string> = {
    sku: "SKU",
    name: "nombre",
    attributes: "variante",
    price: "precio",
    cost: "costo promedio",
    initial_stock: "existencias",
    minimum: "mínimo",
    options: "opciones",
  };
  return typeof row === "number"
    ? "Fila " +
        (row + 1) +
        ": " +
        (issue.code === "custom"
          ? issue.message
          : "Revisa el campo " + (fields[field] ?? field) + ".")
    : "Revisa la operación y la cantidad de filas (1 a 500).";
}

async function validateImport(db: Database, body: unknown) {
  const parsed = csvSchema.safeParse(body);
  if (!parsed.success)
    return {
      valid: false,
      errors: parsed.error.issues.map(validationMessage),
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
      errors.push(
        "Los nombres de producto del grupo " + label + " deben coincidir.",
      );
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

const updateSchema = z.object({
  mode: z.literal("update"),
  rows: z
    .array(
      z
        .object({
          sku: text,
          price: cents.optional(),
          minimum: z.number().int().min(0).max(10000).optional(),
        })
        .strict(),
    )
    .min(1)
    .max(500),
});

async function validateUpdates(db: Database, body: unknown) {
  const parsed = updateSchema.safeParse(body);
  const errors: string[] = [],
    statements: PreparedStatement[] = [];
  const seen = new Set<string>();
  let updatedCount = 0;
  if (!parsed.success)
    errors.push(...parsed.error.issues.map(validationMessage));
  else
    for (const [index, row] of parsed.data.rows.entries()) {
      const variant = await one(
        db,
        "SELECT id,version FROM variants WHERE sku=?",
        row.sku,
      );
      if (!variant || seen.has(row.sku))
        errors.push(
          "Fila " + (index + 1) + ": SKU desconocido o repetido " + row.sku,
        );
      else if (row.price !== undefined || row.minimum !== undefined) {
        updatedCount++;
        statements.push(
          guard(
            db,
            "EXISTS(SELECT 1 FROM variants WHERE id=? AND sku=? AND version=?)",
            variant.id,
            row.sku,
            variant.version,
          ),
          sql(
            db,
            "UPDATE variants SET price=COALESCE(?,price),minimum=COALESCE(?,minimum),version=version+1 WHERE id=?",
            row.price ?? null,
            row.minimum ?? null,
            variant.id,
          ),
        );
      }
      seen.add(row.sku);
    }
  if (!errors.length && !updatedCount)
    errors.push(
      "El lote solo contiene campos vacíos. Indica al menos un precio o mínimo.",
    );
  return {
    valid: !errors.length,
    errors,
    product_count: updatedCount,
    statements,
  };
}

catalogImportRoutes.post("/imports/products/preview", async (c) => {
  authorize(c.get("user"), "finance");
  const body = await c.req.json();
  if (body?.mode === "update") {
    const { statements, ...result } = await validateUpdates(c.env.DB, body);
    return c.json(result);
  }
  return c.json(await validateImport(c.env.DB, body));
});

catalogImportRoutes.post("/imports/products/commit", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const body = await c.req.json();
  const cached = await replay(c.env.DB, "import-products", key(c), body);
  if (cached) return c.json(cached);
  const validation =
    body?.mode === "update"
      ? await validateUpdates(c.env.DB, body)
      : await validateImport(c.env.DB, body);
  if (!validation.valid)
    throw new Problem(422, "IMPORT_INVALID", validation.errors.join("; "));
  const statements: PreparedStatement[] =
    "statements" in validation ? validation.statements : [];
  for (const group of groups("rows" in validation ? validation.rows : []))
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
      "INSERT INTO import_jobs VALUES(?,?,'COMPLETED',?,?,active_branch())",
      job,
      body.rows.length,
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
      { id: job, count: body.rows.length },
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
      "SELECT j.*,u.name AS actor FROM branch_import_jobs j JOIN users u ON u.id=j.actor_id ORDER BY created_at DESC LIMIT 100",
    ),
  );
});
