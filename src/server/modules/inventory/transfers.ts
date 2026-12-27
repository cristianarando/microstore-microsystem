import { transferCost } from "./cost-review";
import { receiveStock } from "./valuation";
import { pageRows } from "../../core/pagination";
import { Hono } from "hono";
import { z } from "zod";
import { authorize, id, Problem, type AppEnv } from "../../core/contracts";
import { atomic, guard, movement, now, one, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { stockUnits as units } from "./quantities";

export const transferRoutes = new Hono<AppEnv>();

transferRoutes.get("/transfers", async (c) => {
  authorize(c.get("user"), "inventory");
  return c.json(
    await pageRows(
      c,
      c.env.DB,
      "SELECT t.*,(t.received_at IS NULL)||t.dispatched_at AS queue_order,(t.destination=active_branch()) AS can_receive,a.name AS origin_name,b.name AS destination_name,v.sku FROM transfers t JOIN branches a ON a.id=t.origin JOIN branches b ON b.id=t.destination JOIN variants v ON v.id=t.variant_id WHERE active_branch() IN(origin,destination) ORDER BY queue_order DESC",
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
    "EXISTS(SELECT 1 FROM branch_inventory WHERE counted=1 AND variant_id=? AND (avg_cost IS NULL OR typeof(avg_cost)='integer') AND on_hand-reserved>=?) AND EXISTS(SELECT 1 FROM branches WHERE id=? AND active=1 AND id<>active_branch())";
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
      `SELECT t.*, ${transferCost} AS reviewed_cost FROM transfers t WHERE id=? AND destination=active_branch()`,
      record,
    );
  if (!t)
    throw new Problem(
      404,
      "NOT_FOUND",
      "Traslado no encontrado en esta sucursal.",
    );
  if (t.received_at) return c.json({ id: record });
  if (t.unit_cost != null && t.reviewed_cost == null)
    throw new Problem(
      409,
      "COST_REVIEW",
      "El propietario debe conciliar el costo del traslado en Inventario.",
    );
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
        ...receiveStock(db, t.variant_id, t.quantity, t.reviewed_cost),
        movement(
          db,
          t.variant_id,
          t.quantity,
          0,
          "TRANSFER_IN",
          record,
          "Recepción de traslado",
          u.id,
          t.reviewed_cost,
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
