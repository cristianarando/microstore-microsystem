import { pageRows } from "../../core/pagination";
import { Hono } from "hono";
import { z } from "zod";
import { authorize, id, Problem, type AppEnv } from "../../core/contracts";
import {
  atomic,
  guard,
  movement,
  now,
  one,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { stockUnits as units } from "./quantities";

export const stockCountRoutes = new Hono<AppEnv>();

stockCountRoutes.get("/stock-counts", async (c) => {
  authorize(c.get("user"), "inventory");
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      "SELECT sc.*,(sc.applied_at IS NULL)||sc.created_at AS queue_order,v.sku FROM stock_counts sc JOIN variants v ON v.id=sc.variant_id WHERE branch_id=active_branch() ORDER BY queue_order DESC",
    ),
  );
});
stockCountRoutes.post("/stock-counts", async (c) => {
  const u = c.get("user");
  authorize(u, "inventory");
  const body = z.object({ variant_id: id }).parse(await c.req.json()),
    db = c.env.DB,
    record = uid();
  return c.json(
    await atomic(
      db,
      "count-start",
      key(c),
      body,
      { id: record },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=? AND counted=1) AND NOT EXISTS(SELECT 1 FROM stock_counts WHERE branch_id=active_branch() AND variant_id=? AND applied_at IS NULL)",
          body.variant_id,
          body.variant_id,
        ),
        sql(
          db,
          "INSERT INTO stock_counts(id,branch_id,variant_id,baseline,actor_id,created_at) SELECT ?,branch_id,variant_id,on_hand,?,? FROM branch_inventory WHERE variant_id=?",
          record,
          u.id,
          now(),
          body.variant_id,
        ),
      ],
      u,
      c.get("requestId"),
      record,
    ),
  );
});
stockCountRoutes.post("/stock-counts/:id/apply", async (c) => {
  const u = c.get("user");
  authorize(u, "inventory");
  const record = c.req.param("id"),
    body = z.object({ quantity: units }).parse(await c.req.json()),
    db = c.env.DB;
  const count = await one(
    db,
    "SELECT * FROM stock_counts WHERE branch_id=active_branch() AND id=?",
    record,
  );
  if (!count) throw new Problem(404, "NOT_FOUND", "Conteo no encontrado.");
  const delta = body.quantity - count.baseline;
  return c.json(
    await atomic(
      db,
      "count-apply:" + record,
      key(c),
      body,
      { id: record, delta },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM stock_counts WHERE id=? AND applied_at IS NULL)",
          record,
        ),
        sql(
          db,
          "UPDATE inventory SET on_hand=on_hand+? WHERE branch_id=active_branch() AND variant_id=?",
          delta,
          count.variant_id,
        ),
        movement(
          db,
          count.variant_id,
          delta,
          0,
          "PHYSICAL_COUNT",
          record,
          "Diferencia de conteo físico",
          u.id,
        ),
        sql(
          db,
          "UPDATE stock_counts SET counted=?,applied_at=? WHERE id=?",
          body.quantity,
          now(),
          record,
        ),
      ],
      u,
      c.get("requestId"),
      record,
    ),
  );
});
