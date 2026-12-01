import { Hono } from "hono";
import { z } from "zod";
import { authorize, id, Problem, type AppEnv } from "../../core/contracts";
import { atomic, guard, now, replay, rows, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { stockUnits as units } from "./quantities";

export const countingRoutes = new Hono<AppEnv>();

countingRoutes.patch("/inventory/:variant/availability", async (c) => {
  const u = c.get("user");
  authorize(u, "inventory");
  const v = c.req.param("variant"),
    body = z
      .object({ offered: z.boolean(), available_today: z.boolean() })
      .parse(await c.req.json());
  return c.json(
    await atomic(
      c.env.DB,
      "availability:" + v,
      key(c),
      body,
      { ok: true },
      [
        guard(
          c.env.DB,
          "EXISTS(SELECT 1 FROM branch_inventory WHERE variant_id=?)",
          v,
        ),
        sql(
          c.env.DB,
          "UPDATE inventory SET offered=?,available_today=? WHERE variant_id=? AND branch_id=active_branch()",
          +body.offered,
          +body.available_today,
          v,
        ),
      ],
      u,
      c.get("requestId"),
      v,
    ),
  );
});

countingRoutes.get("/products/:id/balances", async (c) => {
  authorize(c.get("user"), "owner");
  return c.json(
    await rows(
      c.env.DB,
      "SELECT b.id AS branch_id,b.name,v.id AS variant_id,v.sku,i.on_hand FROM inventory i JOIN branches b ON b.id=i.branch_id JOIN variants v ON v.id=i.variant_id WHERE v.product_id=? ORDER BY b.name,v.sku",
      c.req.param("id"),
    ),
  );
});

countingRoutes.post("/products/:id/counting", async (c) => {
  const u = c.get("user");
  authorize(u, "owner");
  const product = c.req.param("id"),
    db = c.env.DB,
    operation = key(c),
    scope = "product-counting:" + product;
  const body = z
    .object({
      counted: z.boolean(),
      balances: z
        .array(z.object({ variant_id: id, branch_id: id, quantity: units }))
        .default([]),
    })
    .parse(await c.req.json());
  const cached = await replay(db, scope, operation, body);
  if (cached) return c.json(cached);
  const pending = `SELECT b.name || ' · ' || o.code AS label FROM orders o JOIN order_items l ON l.order_id=o.id JOIN variants v ON v.id=l.variant_id JOIN branches b ON b.id=o.branch_id
    WHERE v.product_id=? AND o.status NOT IN ('FULFILLED','CANCELLED')
    UNION SELECT b.name || ' · reserva ' || v.sku FROM inventory i JOIN branches b ON b.id=i.branch_id JOIN variants v ON v.id=i.variant_id WHERE v.product_id=? AND i.reserved>0
    UNION SELECT b.name || ' · traslado ' || t.id FROM transfers t JOIN branches b ON b.id IN (t.origin,t.destination) JOIN variants v ON v.id=t.variant_id WHERE v.product_id=? AND received_at IS NULL
    UNION SELECT b.name || ' · conteo ' || sc.id FROM stock_counts sc JOIN branches b ON b.id=sc.branch_id JOIN variants v ON v.id=sc.variant_id WHERE v.product_id=? AND applied_at IS NULL
    UNION SELECT b.name || ' · compra ' || p.id FROM purchases p JOIN purchase_items l ON l.purchase_id=p.id JOIN variants v ON v.id=l.variant_id JOIN branches b ON b.id=p.branch_id WHERE v.product_id=? AND p.status IN ('ORDERED','PARTIALLY_RECEIVED') AND l.received<l.quantity`;
  const args = [product, product, product, product, product];
  const conflicts = await rows(db, pending, ...args);
  if (conflicts.length)
    throw new Problem(
      409,
      "COUNTING_PENDING",
      "Resuelve primero: " + conflicts.map((row) => row.label).join(", "),
    );
  const statements = [
    guard(db, "NOT EXISTS(" + pending + ")", ...args),
    guard(
      db,
      "EXISTS(SELECT 1 FROM products WHERE id=? AND counted<>?)",
      product,
      +body.counted,
    ),
  ];
  if (body.counted) {
    const current = await rows(
      db,
      "SELECT i.* FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=?",
      product,
    );
    if (current.length !== body.balances.length)
      throw new Problem(
        422,
        "BALANCES_REQUIRED",
        "Ingresa un saldo físico por variante y sucursal.",
      );
    statements.push(
      guard(
        db,
        "(SELECT COUNT(*) FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=?)=?",
        product,
        current.length,
      ),
    );
    for (const row of current) {
      const entry = body.balances.find(
        (b) => b.variant_id === row.variant_id && b.branch_id === row.branch_id,
      );
      if (!entry)
        throw new Problem(
          422,
          "BALANCES_REQUIRED",
          "Falta el saldo de una variante en su sucursal.",
        );
      statements.push(
        sql(
          db,
          "UPDATE inventory SET on_hand=? WHERE variant_id=? AND branch_id=?",
          entry.quantity,
          row.variant_id,
          row.branch_id,
        ),
      );
      statements.push(
        sql(
          db,
          "INSERT INTO inventory_movements VALUES(?,?,?,0,'COUNT_REACTIVATION',?,'Ajuste por reactivación',?,?,?,?)",
          uid(),
          row.variant_id,
          entry.quantity - row.on_hand,
          uid(),
          row.avg_cost,
          u.id,
          now(),
          row.branch_id,
        ),
      );
    }
  } else {
    statements.push(
      sql(
        db,
        "INSERT INTO inventory_movements(id,variant_id,delta,reserve_delta,type,source_id,reason,unit_cost,actor_id,created_at,branch_id) SELECT lower(hex(randomblob(16))),i.variant_id,0,0,'COUNT_PAUSED',? || ':' || i.branch_id,'Último saldo conocido: ' || i.on_hand,i.avg_cost,?,?,i.branch_id FROM inventory i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=?",
        uid(),
        u.id,
        now(),
        product,
      ),
    );
  }
  statements.push(
    sql(
      db,
      "UPDATE products SET counted=?,version=version+1 WHERE id=?",
      +body.counted,
      product,
    ),
  );
  return c.json(
    await atomic(
      db,
      scope,
      operation,
      body,
      { counted: body.counted },
      statements,
      u,
      c.get("requestId"),
      product,
    ),
  );
});
