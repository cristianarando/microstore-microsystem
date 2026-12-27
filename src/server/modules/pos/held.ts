import { Hono } from "hono";
import { z } from "zod";
import {
  cart,
  text,
  authorize,
  id as variantId,
  type AppEnv,
} from "../../core/contracts";
import { atomic, guard, now, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";

export const heldTicketRoutes = new Hono<AppEnv>();

heldTicketRoutes.get("/pos/held", async (c) => {
  authorize(c.get("user"), "sales");
  const tickets = await rows(
    c.env.DB,
    "SELECT * FROM held_tickets WHERE branch_id=active_branch() ORDER BY created_at",
  );
  return c.json(tickets.map((t) => ({ ...t, items: JSON.parse(t.items) })));
});
heldTicketRoutes.post("/pos/held", async (c) => {
  const u = c.get("user");
  authorize(u, "sales");
  const body = z
      .object({ name: text, items: cart, customer_id: variantId.optional() })
      .parse(await c.req.json()),
    db = c.env.DB,
    record = uid();
  return c.json(
    await atomic(
      db,
      "ticket-hold",
      key(c),
      body,
      { id: record },
      [
        guard(db, "EXISTS(SELECT 1 FROM store_config WHERE pos_enabled=1)"),
        ...(body.customer_id
          ? [
              guard(
                db,
                "EXISTS(SELECT 1 FROM branch_customers WHERE id=?)",
                body.customer_id,
              ),
            ]
          : []),
        sql(
          db,
          "INSERT INTO held_tickets VALUES(?,active_branch(),?,?,?,?,?)",
          record,
          body.name,
          JSON.stringify(body.items),
          u.id,
          now(),
          body.customer_id ?? null,
        ),
      ],
      u,
      c.get("requestId"),
      record,
    ),
  );
});

heldTicketRoutes.delete("/pos/held/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "sales");
  const db = c.env.DB,
    id = c.req.param("id");
  return c.json(
    await atomic(
      db,
      "ticket-cancel:" + user.id + ":" + id,
      key(c),
      { id },
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM held_tickets WHERE branch_id=active_branch() AND id=? AND (actor_id=? OR ? IN ('OWNER','ADMIN')))",
          id,
          user.id,
          user.role,
        ),
        sql(
          db,
          "DELETE FROM held_tickets WHERE branch_id=active_branch() AND id=?",
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
