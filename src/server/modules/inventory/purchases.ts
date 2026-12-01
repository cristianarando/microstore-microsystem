import { Hono } from "hono";
import { z } from "zod";
import { authorize, cents, Problem, text, type AppEnv } from "../../core/contracts";
import { atomic, guard, movement, now, one, replay, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { pageRows } from "../../core/pagination";

export const purchaseRoutes = new Hono<AppEnv>();

purchaseRoutes.get("/suppliers", async (c) => {
  authorize(c.get("user"), "inventory");
  return c.json(
    await rows(
      c.env.DB,
      "SELECT s.*,(SELECT COUNT(*) FROM branch_purchases p WHERE p.supplier_id=s.id) AS purchase_count FROM suppliers s ORDER BY s.active DESC, s.name ASC",
    ),
  );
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
          "INSERT INTO suppliers(id,name,phone,notes,active) VALUES(?,?,?,?,1)",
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

purchaseRoutes.post("/suppliers/:id/status", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const body = z.object({ active: z.boolean() }).parse(await c.req.json()),
    id = c.req.param("id");
  return c.json(
    await atomic(
      c.env.DB,
      "supplier-status:" + id,
      key(c),
      body,
      { ok: true },
      [
        guard(c.env.DB, "EXISTS(SELECT 1 FROM suppliers WHERE id=?)", id),
        sql(
          c.env.DB,
          "UPDATE suppliers SET active=? WHERE id=?",
          body.active ? 1 : 0,
          id,
        ),
      ],
      user,
      c.get("requestId"),
      id,
    ),
  );
});

purchaseRoutes.delete("/suppliers/:id", async (c) => {
  const user = c.get("user");
  authorize(user, "inventory");
  const id = c.req.param("id"),
    db = c.env.DB;
  if (!(await one(db, "SELECT id FROM suppliers WHERE id=?", id)))
    throw new Problem(404, "NOT_FOUND", "Proveedor no encontrado.");
  if (
    await one(
      db,
      "SELECT id FROM branch_purchases WHERE supplier_id=? LIMIT 1",
      id,
    )
  )
    throw new Problem(
      409,
      "SUPPLIER_HAS_PURCHASES",
      "Este proveedor tiene órdenes de compra registradas. Desactívalo para conservar el historial.",
    );
  return c.json(
    await atomic(
      db,
      "supplier-delete:" + id,
      key(c),
      { id },
      { ok: true },
      [
        guard(
          db,
          "EXISTS(SELECT 1 FROM suppliers WHERE id=?) AND NOT EXISTS(SELECT 1 FROM branch_purchases WHERE supplier_id=?)",
          id,
          id,
        ),
        sql(db, "DELETE FROM suppliers WHERE id=?", id),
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
    "SELECT p.*,s.name AS supplier FROM branch_purchases p JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.created_at DESC LIMIT 200",
  );
  const items: Record<string, any>[] = [];
  for (let offset = 0; offset < purchases.length; offset += 50) {
    const ids = purchases.slice(offset, offset + 50).map((p) => p.id);
    items.push(
      ...(await rows(
        c.env.DB,
        `SELECT pi.*,v.sku,pr.name FROM branch_purchase_items pi JOIN variants v ON v.id=pi.variant_id JOIN products pr ON pr.id=v.product_id WHERE purchase_id IN (${ids.map(() => "?").join(",")})`,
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
  const supplier = await one<{ active: number }>(
    db,
    "SELECT active FROM suppliers WHERE id=?",
    body.supplier_id,
  );
  if (!supplier)
    throw new Problem(404, "NOT_FOUND", "Proveedor no encontrado.");
  if (!supplier.active)
    throw new Problem(
      409,
      "SUPPLIER_INACTIVE",
      "Este proveedor está inactivo. Actívalo antes de registrar una nueva compra.",
    );
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM suppliers WHERE id=? AND active=1)",
      body.supplier_id,
    ),
    sql(
      db,
      "INSERT INTO purchases(branch_id,id,supplier_id,created_at) VALUES(active_branch(),?,?,?)",
      id,
      body.supplier_id,
      now(),
    ),
    ...body.items.map((i) =>
      guard(
        db,
        "EXISTS(SELECT 1 FROM branch_inventory WHERE counted=1 AND variant_id=?)",
        i.variant_id,
      ),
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
    "SELECT * FROM branch_purchase_items WHERE id=? AND purchase_id=?",
    body.item_id,
    id,
  );
  if (!item)
    throw new Problem(404, "NOT_FOUND", "Línea de compra no encontrada.");
  const receipt = uid();
  const statements = [
    guard(
      db,
      "EXISTS(SELECT 1 FROM branch_purchases WHERE id=? AND status IN('ORDERED','PARTIALLY_RECEIVED'))",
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
      "UPDATE inventory SET avg_cost=CASE WHEN on_hand=0 THEN ? WHEN avg_cost IS NULL THEN NULL ELSE CAST(((on_hand*avg_cost+?*?)*2+on_hand+?)/(2*(on_hand+?)) AS INTEGER) END,on_hand=on_hand+? WHERE variant_id=? AND branch_id=active_branch()",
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
      "UPDATE purchases SET status=CASE WHEN EXISTS(SELECT 1 FROM branch_purchase_items WHERE purchase_id=? AND received<quantity) THEN 'PARTIALLY_RECEIVED' ELSE 'RECEIVED' END,version=version+1 WHERE id=?",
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
          "EXISTS(SELECT 1 FROM branch_purchases WHERE id=? AND version=? AND status IN('ORDERED','PARTIALLY_RECEIVED'))",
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
