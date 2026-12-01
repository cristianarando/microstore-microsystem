import { Hono } from "hono";
import { z } from "zod";
import { authorize, id, Problem, type AppEnv } from "../../core/contracts";
import {
  atomic,
  guard,
  movement,
  now,
  one,
  rows,
  sql,
  uid,
} from "../../core/db";
import { key } from "../../core/idempotency";
import { stockUnits as units } from "./quantities";

export const transferRoutes = new Hono<AppEnv>();

transferRoutes.get("/transfers", async (c) => {
  authorize(c.get("user"), "inventory");
  return c.json(
    await rows(
      c.env.DB,
      "SELECT t.*,(t.destination=active_branch()) AS can_receive,a.name AS origin_name,b.name AS destination_name,v.sku FROM transfers t JOIN branches a ON a.id=t.origin JOIN branches b ON b.id=t.destination JOIN variants v ON v.id=t.variant_id WHERE active_branch() IN(origin,destination) ORDER BY dispatched_at DESC LIMIT 200",
    ),
  );
});
transferRoutes.post("/transfers", async (c) => {
  const u = c.get("user");
  authorize(u, "inventory");
  const body = z
      .object({ destination: id, variant_id: id, quantity: units.min(1) })
      .parse(await c.req.json()),
    db = c.env.DB,
    record = uid();
  const condition =
    "EXISTS(SELECT 1 FROM branch_inventory WHERE counted=1 AND variant_id=? AND on_hand-reserved>=?) AND EXISTS(SELECT 1 FROM branches WHERE id=? AND active=1 AND id<>active_branch())";
  return c.json(
    await atomic(
      db,
      "dispatch",
      key(c),
      body,
      { id: record },
      [
        guard(db, condition, body.variant_id, body.quantity, body.destination),
        sql(
          db,
          "INSERT INTO transfers SELECT ?,active_branch(),?,variant_id,?,avg_cost,?,?,NULL,NULL FROM branch_inventory WHERE variant_id=?",
          record,
          body.destination,
          body.quantity,
          u.id,
          now(),
          body.variant_id,
        ),
        sql(
          db,
          "UPDATE inventory SET on_hand=on_hand-? WHERE branch_id=active_branch() AND variant_id=?",
          body.quantity,
          body.variant_id,
        ),
        sql(
          db,
          "INSERT INTO inventory_movements SELECT ?,variant_id,-quantity,0,'TRANSFER_OUT',id,'Despacho',unit_cost,dispatched_by,dispatched_at,origin FROM transfers WHERE id=?",
          uid(),
          record,
        ),
      ],
      u,
      c.get("requestId"),
      record,
    ),
  );
});
transferRoutes.post("/transfers/:id/receive", async (c) => {
  const u = c.get("user");
  authorize(u, "inventory");
  const record = c.req.param("id"),
    db = c.env.DB,
    t = await one(
      db,
      "SELECT * FROM transfers WHERE id=? AND destination=active_branch()",
      record,
    );
  if (!t)
    throw new Problem(
      404,
      "NOT_FOUND",
      "Traslado no encontrado en esta sucursal.",
    );
  if (t.received_at) return c.json({ id: record });
  return c.json(
    await atomic(
      db,
      "receive:" + record,
      key(c),
      {},
      { id: record },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM transfers WHERE id=? AND destination=active_branch() AND received_at IS NULL)",
          record,
        ),
        sql(
          db,
          "UPDATE inventory SET avg_cost=CASE WHEN on_hand=0 THEN ? WHEN avg_cost IS NULL OR ? IS NULL THEN NULL ELSE (on_hand*avg_cost+?*?+(on_hand+?)/2)/(on_hand+?) END,on_hand=on_hand+? WHERE branch_id=active_branch() AND variant_id=?",
          t.unit_cost,
          t.unit_cost,
          t.quantity,
          t.unit_cost,
          t.quantity,
          t.quantity,
          t.quantity,
          t.variant_id,
        ),
        movement(
          db,
          t.variant_id,
          t.quantity,
          0,
          "TRANSFER_IN",
          record,
          "Recepción de traslado",
          u.id,
          t.unit_cost,
        ),
        sql(
          db,
          "UPDATE transfers SET received_at=?,received_by=? WHERE id=?",
          now(),
          u.id,
          record,
        ),
      ],
      u,
      c.get("requestId"),
      record,
    ),
  );
});
