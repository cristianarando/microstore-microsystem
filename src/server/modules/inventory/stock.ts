import { Hono } from "hono";
import { z } from "zod";
import { unresolvedCosts } from "./cost-review";
import {
  authorize,
  cents,
  Problem,
  text,
  type AppEnv,
} from "../../core/contracts";
import { atomic, guard, movement, one, replay, sql, uid } from "../../core/db";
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

inventoryStockRoutes.get("/inventory/cost-reviews", async (c) => {
  authorize(c.get("user"), "owner");
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      `SELECT * FROM (${unresolvedCosts}) ORDER BY sku`,
    ),
  );
});

inventoryStockRoutes.post("/inventory/cost-reviews", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
    .object({
      id: text,
      expected: z.number().nonnegative(),
      quantity: z.number().int().nonnegative(),
      cost: cents,
      reason: z.string().trim().min(8).max(400),
    })
    .parse(await c.req.json());
  const db = c.env.DB,
    scope = "cost-review",
    operation = key(c);
  const prior = await replay(db, scope, operation, body);
  if (prior) return c.json(prior);
  const match = `SELECT * FROM (${unresolvedCosts}) WHERE id=? AND original=? AND quantity=?`;
  const params = [body.id, body.expected, body.quantity];
  const row = await one(db, match, ...params);
  if (!row)
    throw new Problem(
      409,
      "COST_CHANGED",
      "La valoración cambió o ya se revisó. Actualiza la lista.",
    );
  const id = row.kind === "COST_STOCK" ? uid() : row.source;
  const statements = [
    guard(db, `EXISTS(${match})`, ...params),
    movement(
      db,
      row.variant_id,
      0,
      0,
      row.kind,
      id,
      `Costo unitario en centavos de ${row.original} a ${body.cost}. ${body.reason}`,
      user.id,
      body.cost,
    ),
  ];
  if (row.kind === "COST_STOCK")
    statements.push(
      sql(
        db,
        "UPDATE inventory SET avg_cost=? WHERE branch_id=active_branch() AND variant_id=?",
        body.cost,
        row.variant_id,
      ),
    );
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { id },
      statements,
      user,
      c.get("requestId"),
      id,
    ),
  );
});
