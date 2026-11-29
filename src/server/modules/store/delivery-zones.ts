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
      "SELECT * FROM delivery_zones WHERE active=1 ORDER BY fee",
    ),
  ),
);

deliveryZoneRoutes.get("/delivery-zones", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(
    await rows(
      c.env.DB,
      `SELECT z.*, COUNT(o.id) AS order_count
       FROM delivery_zones z
       LEFT JOIN orders o ON o.delivery_zone_id=z.id
       GROUP BY z.id
       ORDER BY z.fee, z.name`,
    ),
  );
});

deliveryZoneRoutes.post("/delivery-zones", async (c) => {
  authorize(c.get("user"), "owner");
  const body = z.object({ name: text, fee: cents }).parse(await c.req.json()),
    id = uid();
  return c.json(
    await atomic(
      c.env.DB,
      "delivery-zone",
      key(c),
      body,
      { id },
      [
        sql(
          c.env.DB,
          "INSERT INTO delivery_zones(id,name,fee) VALUES(?,?,?)",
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
        sql(
          c.env.DB,
          "UPDATE delivery_zones SET active=? WHERE id=?",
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
  const body = z.object({ name: text, fee: cents }).parse(await c.req.json()),
    id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "delivery-edit:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(c.env.DB, "EXISTS(SELECT 1 FROM delivery_zones WHERE id=?)", id),
        sql(
          c.env.DB,
          "UPDATE delivery_zones SET name=?,fee=? WHERE id=?",
          body.name,
          body.fee,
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
  if (!(await one(db, "SELECT id FROM delivery_zones WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Zona de delivery no encontrada.");
  return c.json(
    await atomic(
      db,
      "delivery-delete:" + id,
      key(c),
      { id },
      { ok: true },
      [
        guard(db, "EXISTS(SELECT 1 FROM delivery_zones WHERE id=?)", id),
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
