import { Hono } from "hono";
import { z } from "zod";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, movement, now, one, replay, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows } from "../../core/pagination";

export const purchaseRoutes = new Hono<AppEnv>();

purchaseRoutes.get("/suppliers", async (c) => {
  authorize(c.get("user"), "inventory");
  return c.json(await rows(c.env.DB, "SELECT * FROM suppliers ORDER BY name"));
});

purchaseRoutes.post("/suppliers", async (c) => {
  authorize(c.get("user"), "inventory");
  const body = z
      .object({
        name: text,
        phone: z.string().max(30),
        notes: z.string().max(500).default(""),
      })
      .parse(await c.req.json()),
    id = uid();
  return c.json(
    await atomic(
      c.env.DB,
      "supplier",
      key(c),
      body,
      { id },
      [
        sql(
          c.env.DB,
          "INSERT INTO suppliers VALUES(?,?,?,?)",
          id,
          body.name,
          body.phone,
          body.notes,
        ),
      ],
      c.get("user"),
      c.get("requestId"),
      id,
    ),
  );
});

purchaseRoutes.patch("/suppliers/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const body = z
      .object({
        name: text,
        phone: z.string().max(30),
        notes: z.string().max(500),
      })
      .parse(await c.req.json()),
    id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "supplier-edit:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(c.env.DB, "EXISTS(SELECT 1 FROM suppliers WHERE id=?)", id),
        sql(
          c.env.DB,
          "UPDATE suppliers SET name=?,phone=?,notes=? WHERE id=?",
          body.name,
          body.phone,
          body.notes,
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

purchaseRoutes.get("/purchases", async (c) => {
  authorize(c.get("user"), "inventory");
  const purchases = await pageRows(
    c,
    c.env.DB,
    "SELECT p.*,s.name AS supplier FROM purchases p JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.created_at DESC LIMIT 200",
  );
  const items: Record<string, any>[] = [];
  for (let offset = 0; offset < purchases.length; offset += 50) {
    const ids = purchases.slice(offset, offset + 50).map((p) => p.id);
    items.push(
      ...(await rows(
        c.env.DB,
        `SELECT pi.*,v.sku,pr.name FROM purchase_items pi JOIN variants v ON v.id=pi.variant_id JOIN products pr ON pr.id=v.product_id WHERE purchase_id IN (${ids.map(() => "?").join(",")})`,
        ...ids,
      )),
    );
  }
  for (const purchase of purchases)
    purchase.items = items.filter((i) => i.purchase_id === purchase.id);
  return c.json(purchases);
});

purchaseRoutes.post("/purchases", async (c) => {
  authorize(c.get("user"), "inventory");
  const body = z
      .object({
        supplier_id: text,
        items: z
          .array(
            z.object({
              variant_id: text,
              quantity: z.number().int().min(1).max(100000),
              cost: cents,
            }),
          )
          .min(1)
          .max(100)
          .refine(
            (items) =>
              new Set(items.map((item) => item.variant_id)).size ===
              items.length,
            "No repitas una variante en la compra.",
          ),
      })
      .parse(await c.req.json()),
    id = uid(),
    db = c.env.DB;
  const statements = [
    sql(
      db,
      "INSERT INTO purchases(id,supplier_id,created_at) VALUES(?,?,?)",
      id,
      body.supplier_id,
      now(),
    ),
    ...body.items.map((i) =>
      sql(
        db,
        "INSERT INTO purchase_items(id,purchase_id,variant_id,quantity,cost) VALUES(?,?,?,?,?)",
        uid(),
        id,
        i.variant_id,
        i.quantity,
        i.cost,
      ),
    ),
  ];
  return c.json(
    await atomic(
      db,
      "purchase",
      key(c),
      body,
      { id },
      statements,
      c.get("user"),
      c.get("requestId"),
      id,
    ),
  );
});

purchaseRoutes.post("/purchases/:id/receive", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const body = z
      .object({
        item_id: text,
        quantity: z.number().int().min(1).max(100000),
        cost: cents,
      })
      .parse(await c.req.json()),
    db = c.env.DB,
    id = c.req.param("id"),
    scope = "purchase-receive:" + id,
    operation = key(c);
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const item = await one(
    db,
    "SELECT * FROM purchase_items WHERE id=? AND purchase_id=?",
    body.item_id,
    id,
  );
  if (!item)
    throw new Problem(404, "NOT_FOUND", "Línea de compra no encontrada.");
  const receipt = uid();
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM purchases WHERE id=? AND status IN('ORDERED','PARTIALLY_RECEIVED'))",
      id,
    ),
    sql(
      db,
      "UPDATE purchase_items SET received=received+? WHERE id=?",
      body.quantity,
      item.id,
    ),
    sql(
      db,
      "INSERT INTO purchase_receipts VALUES(?,?,?,?,?,?)",
      receipt,
      item.id,
      body.quantity,
      body.cost,
      user.id,
      now(),
    ),
    sql(
      db,
      "UPDATE inventory SET avg_cost=CASE WHEN on_hand=0 THEN ? WHEN avg_cost IS NULL THEN NULL ELSE CAST(((on_hand*avg_cost+?*?)*2+on_hand+?)/(2*(on_hand+?)) AS INTEGER) END,on_hand=on_hand+? WHERE variant_id=?",
      body.cost,
      body.quantity,
      body.cost,
      body.quantity,
      body.quantity,
      body.quantity,
      item.variant_id,
    ),
    movement(
      db,
      item.variant_id,
      body.quantity,
      0,
      "PURCHASE_IN",
      receipt,
      "Recepción de compra",
      user.id,
      body.cost,
    ),
    sql(
      db,
      "UPDATE purchases SET status=CASE WHEN EXISTS(SELECT 1 FROM purchase_items WHERE purchase_id=? AND received<quantity) THEN 'PARTIALLY_RECEIVED' ELSE 'RECEIVED' END,version=version+1 WHERE id=?",
      id,
      id,
    ),
  ];
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { id: receipt },
      statements,
      user,
      c.get("requestId"),
      receipt,
    ),
  );
});

purchaseRoutes.post("/purchases/:id/cancel-remainder", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const body = z
      .object({ version: z.number().int(), reason: z.string().min(3).max(500) })
      .parse(await c.req.json()),
    id = c.req.param("id"),
    db = c.env.DB;
  return c.json(
    await atomic(
      db,
      "purchase-cancel:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM purchases WHERE id=? AND version=? AND status IN('ORDERED','PARTIALLY_RECEIVED'))",
          id,
          body.version,
        ),
        sql(
          db,
          "UPDATE purchases SET status='CANCELLED_REMAINDER',version=version+1 WHERE id=?",
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});
