import { Hono } from "hono";
import { authorize, Problem, type AppEnv, type Bindings } from "../../core/contracts";
import { atomic, guard, one, replay, sql, uid } from "../../core/db";
import { key } from "../../core/idempotency";
import { sanitizePng } from "./png";

export const mediaRoutes = new Hono<AppEnv>();

async function deleteIfUnreferenced(
  env: Bindings,
  objectKey: string | null | undefined,
) {
  if (!objectKey) return;
  const used = await one(
    env.DB,
    "SELECT id FROM products WHERE image_key=? UNION ALL SELECT id FROM store_config WHERE logo_key=? OR qr_key=? UNION ALL SELECT id FROM branch_attachments WHERE object_key=? LIMIT 1",
    objectKey,
    objectKey,
    objectKey,
    objectKey,
  );
  if (!used) await env.BUCKET.delete(objectKey).catch(() => {});
}

async function upload(c: any, kind: string, productId?: string) {
  const user = c.get("user");
  authorize(user, productId ? "finance" : "owner");
  const buffer = await c.req.arrayBuffer();
  const sanitized = await sanitizePng(buffer);
  const digest = Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
  const scope = "image-upload:" + kind + (productId ?? ""),
    operation = key(c),
    body = { digest };
  const cached = await replay(c.env.DB, scope, operation, body);
  if (cached) return c.json(cached);
  const previous = productId
    ? (
        await one(
          c.env.DB,
          "SELECT image_key AS key FROM products WHERE id=?",
          productId,
        )
      )?.key
    : (
        await one(
          c.env.DB,
          `SELECT ${kind === "logo" ? "logo_key" : "qr_key"} AS key FROM store_config WHERE id=1`,
        )
      )?.key;
  const objectKey = uid() + ".png";
  await c.env.BUCKET.put(objectKey, sanitized, {
    httpMetadata: { contentType: "image/png" },
  });
  try {
    const statements = productId
      ? [
          guard(
            c.env.DB,
            "EXISTS(SELECT 1 FROM products WHERE id=?)",
            productId,
          ),
          sql(
            c.env.DB,
            "UPDATE products SET image_key=?,version=version+1 WHERE id=?",
            objectKey,
            productId,
          ),
        ]
      : [
          sql(
            c.env.DB,
            `UPDATE store_config SET ${kind === "logo" ? "logo_key" : "qr_key"}=?,version=version+1 WHERE id=1`,
            objectKey,
          ),
        ];
    const result = (await atomic(
      c.env.DB,
      scope,
      operation,
      body,
      { key: objectKey },
      statements,
      user,
      c.get("requestId"),
      productId ?? "store",
    )) as { key: string };
    if (result.key !== objectKey) await c.env.BUCKET.delete(objectKey);
    else if (previous && previous !== objectKey)
      await deleteIfUnreferenced(c.env, previous);
    return c.json(result);
  } catch (e) {
    await c.env.BUCKET.delete(objectKey);
    throw e;
  }
}

mediaRoutes.post("/admin/products/:id/images", (c) =>
  upload(c, "product", c.req.param("id")),
);

mediaRoutes.post("/admin/config/images/:kind", (c) => {
  const kind = c.req.param("kind");
  if (!["logo", "qr"].includes(kind))
    throw new Problem(404, "NOT_FOUND", "Tipo de imagen no disponible.");
  return upload(c, kind);
});

mediaRoutes.delete("/admin/config/images/:kind", async (c) => {
  const user = c.get("user");
  authorize(user, "owner");
  const kind = c.req.param("kind");
  if (!["logo", "qr"].includes(kind))
    throw new Problem(404, "NOT_FOUND", "Tipo de imagen no disponible.");
  const col = kind === "logo" ? "logo_key" : "qr_key";
  const previous = (
    await one(c.env.DB, `SELECT ${col} AS key FROM store_config WHERE id=1`)
  )?.key;
  const result = await atomic(
    c.env.DB,
    "image-delete:" + kind,
    key(c),
    { kind },
    { ok: true },
    [
      sql(
        c.env.DB,
        `UPDATE store_config SET ${col}=NULL,version=version+1 WHERE id=1`,
      ),
    ],
    user,
    c.get("requestId"),
    "store",
  );
  if (previous) await deleteIfUnreferenced(c.env, previous);
  return c.json(result);
});

mediaRoutes.get("/public/images/:key", async (c) => {
  const objectKey = c.req.param("key");
  if (!/^[a-f0-9-]+\.png$/.test(objectKey))
    throw new Problem(404, "NOT_FOUND", "Imagen no disponible.");
  const allowed = await one(
    c.env.DB,
    "SELECT id FROM products WHERE image_key=? AND published=1 AND archived=0 UNION ALL SELECT id FROM store_config WHERE logo_key=? OR qr_key=? LIMIT 1",
    objectKey,
    objectKey,
    objectKey,
  );
  if (!allowed) throw new Problem(404, "NOT_FOUND", "Imagen no disponible.");
  const object = await c.env.BUCKET.get(objectKey);
  if (!object) throw new Problem(404, "NOT_FOUND", "Imagen no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/png",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public,max-age=3600",
    },
  });
});

mediaRoutes.post("/admin/expenses/:id/attachments", async (c) => {
  const user = c.get("user");
  authorize(user, "finance");
  const expenseId = c.req.param("id");
  if (
    !(await one(
      c.env.DB,
      "SELECT id FROM branch_expenses WHERE id=?",
      expenseId,
    ))
  )
    throw new Problem(404, "NOT_FOUND", "Gasto no encontrado.");
  const buffer = await c.req.arrayBuffer(),
    sanitized = await sanitizePng(buffer),
    id = uid(),
    objectKey = `attachments/${id}.png`,
    fingerprint = Array.from(
      new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
      (b) => b.toString(16).padStart(2, "0"),
    ).join(""),
    scope = "expense-attachment:" + expenseId,
    operation = key(c);
  const cached = await replay(c.env.DB, scope, operation, {
    digest: fingerprint,
  });
  if (cached) return c.json(cached);
  await c.env.BUCKET.put(objectKey, sanitized, {
    httpMetadata: { contentType: "image/png" },
  });
  try {
    const result = (await atomic(
      c.env.DB,
      scope,
      operation,
      { digest: fingerprint },
      { id },
      [
        sql(
          c.env.DB,
          "INSERT INTO attachments VALUES(?,?,?,?,?,?)",
          id,
          expenseId,
          objectKey,
          "comprobante.png",
          user.id,
          new Date().toISOString(),
        ),
      ],
      user,
      c.get("requestId"),
      expenseId,
    )) as { id: string };
    if (result.id !== id) await c.env.BUCKET.delete(objectKey);
    return c.json(result);
  } catch (e) {
    await c.env.BUCKET.delete(objectKey);
    throw e;
  }
});

mediaRoutes.get("/admin/expenses/:id/attachments", async (c) => {
  authorize(c.get("user"), "finance");
  return c.json(
    (
      await c.env.DB.prepare(
        "SELECT id,filename,created_at FROM branch_attachments WHERE expense_id=? ORDER BY created_at DESC",
      )
        .bind(c.req.param("id"))
        .all()
    ).results,
  );
});

mediaRoutes.get("/admin/attachments/:id", async (c) => {
  authorize(c.get("user"), "finance");
  const attachment = await one(
    c.env.DB,
    "SELECT * FROM branch_attachments WHERE id=?",
    c.req.param("id"),
  );
  if (!attachment)
    throw new Problem(404, "NOT_FOUND", "Comprobante no disponible.");
  const object = await c.env.BUCKET.get(attachment.object_key);
  if (!object)
    throw new Problem(404, "NOT_FOUND", "Comprobante no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/png",
      "Content-Disposition": 'inline; filename="comprobante.png"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});

mediaRoutes.get("/admin/images/:key", async (c) => {
  const objectKey = c.req.param("key");
  if (
    !/^[a-f0-9-]+\.png$/.test(objectKey) ||
    !(await one(
      c.env.DB,
      "SELECT id FROM products WHERE image_key=? UNION ALL SELECT id FROM store_config WHERE logo_key=? OR qr_key=? LIMIT 1",
      objectKey,
      objectKey,
      objectKey,
    ))
  )
    throw new Problem(404, "NOT_FOUND", "Imagen no disponible.");
  const object = await c.env.BUCKET.get(objectKey);
  if (!object) throw new Problem(404, "NOT_FOUND", "Imagen no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "image/png",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
