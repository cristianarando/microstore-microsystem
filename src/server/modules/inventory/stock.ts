import { Hono } from "hono";
import { z } from "zod";
import { authorize, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, movement, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows, searchWords } from "../../core/pagination";

export const inventoryStockRoutes = new Hono<AppEnv>();

inventoryStockRoutes.get("/inventory/movements", async (c) => {
  authorize(c.get("user"), "inventory");
  const words = searchWords(c.req.query("q"));
  const where = words.length
    ? " WHERE " +
      words
        .map(
          () =>
            "instr(search_fold(p.name || ' ' || v.sku || ' ' || v.attributes || ' ' || COALESCE(v.barcode,'') || ' ' || m.reason), search_fold(?)) > 0",
        )
        .join(" AND ")
    : "";
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT m.*,v.sku,v.attributes,v.barcode,p.name,u.name AS actor FROM branch_inventory_movements m JOIN variants v ON v.id=m.variant_id JOIN products p ON p.id=v.product_id LEFT JOIN users u ON u.id=m.actor_id${where} ORDER BY m.created_at DESC LIMIT 500`,
      ...words,
    ),
  );
});

inventoryStockRoutes.post("/inventory/adjustments", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const body = z
      .object({
        variant_id: text,
        delta: z
          .number()
          .int()
          .min(-100000)
          .max(100000)
          .refine((n) => n !== 0),
        expected: z
          .object({
            on_hand: z.number().int().nonnegative(),
            reserved: z.number().int().nonnegative(),
          })
          .optional(),
        reason: z.string().min(3).max(500),
      })
      .parse(await c.req.json()),
    id = uid(),
    db = c.env.DB;
  const stmts = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=? AND counted=1 AND (? IS NULL OR (on_hand=? AND reserved=?)))",
      body.variant_id,
      body.expected?.on_hand ?? null,
      body.expected?.on_hand ?? null,
      body.expected?.reserved ?? null,
    ),
    db
      .prepare(
        "UPDATE inventory SET on_hand=on_hand+? WHERE variant_id=? AND branch_id=active_branch()",
      )
      .bind(body.delta, body.variant_id),
    movement(
      db,
      body.variant_id,
      body.delta,
      0,
      "ADJUSTMENT",
      id,
      body.reason,
      user.id,
    ),
  ];
  return c.json(
    await atomic(
      db,
      "inventory-adjust",
      key(c),
      body,
      { id },
      stmts,
      user,
      c.get("requestId"),
      id,
    ),
  );
});
