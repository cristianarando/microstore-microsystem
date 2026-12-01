import type { Database } from "../../../runtime/contracts";
import { z } from "zod";
import { maxProductVariants } from "../../../shared/variant-options";
import { cents, text } from "../../core/contracts";
import { movement, now, sql, uid } from "../../core/db";
import { optionColumns, variantOptions } from "./variant-options";

export const variantSchema = z.object({
  sku: text,
  attributes: text.default("Única"),
  options: variantOptions,
  price: cents,
  cost: cents.nullable(),
  minimum: z.number().int().min(0).max(10000),
  barcode: z.string().max(100).optional(),
  initial_stock: z.number().int().min(0).max(100000),
});

export const productSchema = z
  .object({
    name: text,
    description: z.string().max(3000).default(""),
    category_id: z.string().nullable(),
    published: z.boolean(),
    variants: z.array(variantSchema).min(1).max(maxProductVariants),
  })
  .refine((b) => {
    const options = b.variants.map((v) =>
      optionColumns(v.options, v.attributes),
    );
    return (
      new Set(b.variants.map((v) => v.sku)).size === b.variants.length &&
      new Set(options.map((o) => o.label)).size === options.length &&
      new Set(options.map((o) => o.key ?? o.label)).size === options.length
    );
  }, "Los SKU y las variantes deben ser únicos.");

export function productStatements(
  db: Database,
  body: z.infer<typeof productSchema>,
  actor: string,
) {
  const id = uid(),
    statements = [
      sql(
        db,
        "INSERT INTO products(id,name,description,category_id,published,created_at) VALUES(?,?,?,?,?,?)",
        id,
        body.name,
        body.description,
        body.category_id,
        body.published ? 1 : 0,
        now(),
      ),
    ];
  for (const variant of body.variants) {
    const variantId = uid();
    const options = optionColumns(variant.options, variant.attributes);
    statements.push(
      sql(
        db,
        "INSERT INTO variants(id,product_id,sku,attributes,price,minimum,barcode,options_json,option_key) VALUES(?,?,?,?,?,?,?,?,?)",
        variantId,
        id,
        variant.sku,
        options.label,
        variant.price,
        variant.minimum,
        variant.barcode?.trim() || null,
        options.json,
        options.key,
      ),
      sql(
        db,
        "INSERT INTO inventory(branch_id,variant_id,on_hand,avg_cost) VALUES(active_branch(),?,?,?)",
        variantId,
        variant.initial_stock,
        variant.cost,
      ),
    );
    if (variant.initial_stock)
      statements.push(
        movement(
          db,
          variantId,
          variant.initial_stock,
          0,
          "INITIAL",
          id,
          "Stock inicial validado",
          actor,
          variant.cost,
        ),
      );
  }
  return { id, statements };
}
