import { Hono } from "hono";
import { z } from "zod";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, one, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";

export const publicDeliveryZoneRoutes = new Hono<AppEnv>();
export const deliveryZoneRoutes = new Hono<AppEnv>();

publicDeliveryZoneRoutes.get("/delivery-zones", async (c) =>
  c.json(
    await rows(
      c.env.DB,
      "SELECT z.* FROM delivery_zones z JOIN branches b ON b.id=z.branch_id WHERE EXISTS(SELECT 1 FROM store_config WHERE catalog_enabled=1 AND orders_enabled=1 AND delivery_enabled=1) AND z.active=1 AND b.active=1 AND b.delivery_enabled=1 ORDER BY fee",
    ),
  ),
);

deliveryZoneRoutes.get("/delivery-zones", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(
    await rows(
      c.env.DB,
      `SELECT z.*, COUNT(o.id) AS order_count
       FROM branch_delivery_zones z
       LEFT JOIN branch_orders o ON o.delivery_zone_id=z.id
       GROUP BY z.id
       ORDER BY z.fee, z.name`,
    ),
  );
});

deliveryZoneRoutes.post("/delivery-zones", async (c) => {
  authorize(c.get("user"), "owner");
  const body = z
      .object({ name: text, fee: cents, branch_id: text.optional() })
      .parse(await c.req.json()),
    id = uid();
  return c.json(
    await atomic(
      c.env.DB,
      "delivery-zone",
      key(c),
      body,
      { id },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM branches WHERE id=COALESCE(?,active_branch()) AND active=1)",
          body.branch_id ?? null,
        ),
        sql(
          c.env.DB,
          "INSERT INTO delivery_zones(branch_id,id,name,fee) VALUES(COALESCE(?,active_branch()),?,?,?)",
          body.branch_id ?? null,
          id,
          body.name,
          body.fee,
        ),
      ],
      c.get("user"),
      c.get("requestId"),
      id,
    ),
  );
});

deliveryZoneRoutes.post("/delivery-zones/:id/toggle", async (c) => {
  authorize(c.get("user"), "owner");
  const body = z.object({ active: z.boolean() }).parse(await c.req.json()),
    id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "delivery-toggle:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(c.env.DB, "EXISTS(SELECT 1 FROM delivery_zones WHERE id=? AND branch_id=active_branch())", id),
        sql(
          c.env.DB,
          "UPDATE delivery_zones SET active=? WHERE id=? AND branch_id=active_branch()",
          body.active ? 1 : 0,
          id,
        ),
      ],
      c.get("user"),
      c.get("requestId"),
      id,
    ),
  );
});

deliveryZoneRoutes.patch("/delivery-zones/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const body = z
      .object({ name: text, fee: cents, branch_id: text.optional() })
      .parse(await c.req.json()),
    id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "delivery-edit:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM branch_delivery_zones WHERE id=?)",
          id,
        ),
        sql(
          c.env.DB,
          "UPDATE delivery_zones SET name=?,fee=?,branch_id=COALESCE(?,branch_id) WHERE id=? AND branch_id=active_branch()",
          body.name,
          body.fee,
          body.branch_id ?? null,
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

deliveryZoneRoutes.delete("/delivery-zones/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const id = c.req.param("id"),
    db = c.env.DB;
  if (!(await one(db, "SELECT id FROM branch_delivery_zones WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Zona de delivery no encontrada.");
  return c.json(
    await atomic(
      db,
      "delivery-delete:" + id,
      key(c),
      { id },
      { ok: true },
      [
        guard(db, "EXISTS(SELECT 1 FROM branch_delivery_zones WHERE id=?)", id),
        sql(
          db,
          "UPDATE orders SET delivery_zone_id=NULL WHERE delivery_zone_id=?",
          id,
        ),
        sql(db, "DELETE FROM delivery_zones WHERE id=?", id),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
