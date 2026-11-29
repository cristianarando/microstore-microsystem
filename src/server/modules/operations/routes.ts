import { Hono } from "hono";
import { z } from "zod";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { unseal } from "../../core/crypto";
import { guard, hash, now, one, rows, sql, uid } from "../../core/db";
import { closeStoreEvents } from "../../core/events";
import { beginBackup, createBackup, readSnapshot } from "./backup";
import {
  backupTables,
  digest,
  integrity,
  schema,
  VERSION,
  type Snapshot,
} from "./integrity";
import { maintenance, restoreSnapshot } from "./maintenance";

export const operationsRoutes = new Hono<AppEnv>();

operationsRoutes.get("/admin/backups", async (c) => {
  authorize(c.get("user"), "owner");
  return c.json({
    available: !!c.env.BACKUP_SECRET,
    runs: await rows(
      c.env.DB,
      "SELECT *, (status='RUNNING' AND julianday(created_at)>julianday('now','-1 hour')) AS running FROM backup_runs ORDER BY created_at DESC LIMIT 100",
    ),
  });
});

operationsRoutes.post("/admin/backups", async (c) => {
  authorize(c.get("user"), "owner");
  const id = await beginBackup(c.env);
  c.env.runInBackground(createBackup(c.env, id));
  return c.json({ id, status: "RUNNING" }, 202);
});

operationsRoutes.get("/admin/backups/:id/download", async (c) => {
  authorize(c.get("user"), "owner");
  const run = await one(
    c.env.DB,
    "SELECT * FROM backup_runs WHERE id=? AND status='COMPLETED'",
    c.req.param("id"),
  );
  if (!run) throw new Problem(404, "NOT_FOUND", "Respaldo no disponible.");
  const object = await c.env.BUCKET.get(run.object_key);
  if (!object) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="microstore-${run.id}.enc"`,
      "Cache-Control": "no-store",
      "X-Checksum-SHA256": run.checksum,
    },
  });
});

operationsRoutes.get("/admin/backups/:id/media", async (c) => {
  authorize(c.get("user"), "owner");
  const snapshot = await readSnapshot(c.env, c.req.param("id")),
    objectKey = c.req.query("key"),
    entry = snapshot.media.find((m) => m.key === objectKey);
  if (!entry) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  const object = await c.env.BUCKET.get(entry.backup_key);
  if (!object) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Checksum-SHA256": entry.checksum,
    },
  });
});

operationsRoutes.get("/admin/backups/:id/manifest", async (c) => {
  authorize(c.get("user"), "owner");
  const snapshot = await readSnapshot(c.env, c.req.param("id"));
  return c.json({
    version: snapshot.version,
    created_at: snapshot.created_at,
    source_installation: snapshot.source_installation,
    media: snapshot.media.map(({ key, checksum, size }) => ({
      key,
      checksum,
      size,
    })),
  });
});

operationsRoutes.get("/admin/integrity", async (c) => {
  authorize(c.get("user"), "owner");
  return c.json(await integrity(c.env.DB));
});

operationsRoutes.use("/operations/*", async (c, next) => {
  const provided = c.req.header("X-Microstore-Operations") ?? "";
  if (
    !c.env.OPERATIONS_SECRET ||
    (await hash(provided)) !== (await hash(c.env.OPERATIONS_SECRET))
  )
    throw new Problem(
      403,
      "OPERATIONS_DENIED",
      "La autorización operativa no es válida.",
    );
  await next();
});

operationsRoutes.post("/operations/backup", async (c) => {
  const id = await beginBackup(c.env);
  return c.json(await createBackup(c.env, id));
});

operationsRoutes.post("/operations/restore/start", async (c) => {
  const body = z
    .object({
      snapshot: z.string().max(12_000_000),
      expected_source: z.string().min(1).max(200),
    })
    .parse(await c.req.json());
  let snapshot: Snapshot;
  try {
    snapshot = JSON.parse(
      await unseal(body.snapshot, c.env.BACKUP_SECRET, "microstore-backup-v1"),
    );
  } catch {
    throw new Problem(
      422,
      "RESTORE_INVALID",
      "No se pudo verificar el respaldo.",
    );
  }
  const currentSchema = await schema(c.env.DB);
  const beforeLifecycle = {
    ...currentSchema,
    suppliers: currentSchema.suppliers.filter((column) => column !== "active"),
  };
  const beforeMap = {
    ...beforeLifecycle,
    store_config: currentSchema.store_config.filter(
      (column) => column !== "maps_url" && column !== "maps_embed",
    ),
  };
  const beforeTender = {
    ...beforeMap,
    orders: currentSchema.orders.filter((column) => column !== "cash_received"),
  };
  const beforeOptions = {
    ...beforeTender,
    variants: currentSchema.variants.filter(
      (column) => column !== "options_json" && column !== "option_key",
    ),
  };
  const beforeZones = {
    ...beforeOptions,
    orders: beforeTender.orders.filter(
      (column) =>
        column !== "delivery_zone_name" && column !== "delivery_zone_id",
    ),
  };
  const suppliedSchema = JSON.stringify(snapshot.schema);
  if (
    snapshot.version !== VERSION ||
    snapshot.source_installation !== body.expected_source ||
    ![
      currentSchema,
      beforeLifecycle,
      beforeMap,
      beforeTender,
      beforeOptions,
      beforeZones,
    ].some((s) => suppliedSchema === JSON.stringify(s))
  )
    throw new Problem(
      409,
      "RESTORE_SCHEMA",
      "El origen o la versión del respaldo no coincide con esta instalación.",
    );
  const job = uid(),
    snapshotKey = `restore/${job}/snapshot.enc`;
  await c.env.BUCKET.put(snapshotKey, body.snapshot);
  try {
    await c.env.DB.batch([
      guard(
        c.env.DB,
        "NOT EXISTS(SELECT 1 FROM users) AND NOT EXISTS(SELECT 1 FROM orders) AND NOT EXISTS(SELECT 1 FROM restore_state)",
      ),
      sql(
        c.env.DB,
        "INSERT INTO restore_state VALUES(1,?,?,0,?)",
        job,
        snapshotKey,
        now(),
      ),
      sql(c.env.DB, "DELETE FROM transaction_guards"),
    ]);
  } catch {
    await c.env.BUCKET.delete(snapshotKey);
    throw new Problem(
      409,
      "RESTORE_REQUIRES_EMPTY",
      "Solo se puede restaurar en una base nueva y aislada.",
    );
  }
  closeStoreEvents(c.env.DB);
  return c.json({
    job_id: job,
    rows: backupTables.reduce(
      (sum, t) => sum + (snapshot.tables[t]?.length ?? 0),
      0,
    ),
    media: snapshot.media.map(({ key, checksum, size }) => ({
      key,
      checksum,
      size,
    })),
  });
});

operationsRoutes.post("/operations/restore/:id/step", async (c) => {
  const { state, snapshot } = await restoreSnapshot(c.env, c.req.param("id")),
    records = backupTables.flatMap((table) =>
      (snapshot.tables[table] ?? []).map((record) => ({ table, record })),
    ),
    chunk = records.slice(state.row_offset, state.row_offset + 100);
  if (!chunk.length) return c.json({ offset: state.row_offset, done: true });
  const statements = [
    guard(
      c.env.DB,
      "EXISTS(SELECT 1 FROM restore_state WHERE id=1 AND job_id=? AND row_offset=?)",
      state.job_id,
      state.row_offset,
    ),
  ];
  for (const { table, record } of chunk) {
    const columns = snapshot.schema[table];
    if (
      table === "idempotency" &&
      /^(team-add$|password-reset:|account-password:)/.test(record.scope)
    )
      record.request_hash = "retired";
    if (Object.keys(record).some((k) => !columns.includes(k)))
      throw new Problem(
        422,
        "RESTORE_COLUMNS",
        "El respaldo contiene columnas no compatibles.",
      );
    const suffix =
      table === "account_security"
        ? " ON CONFLICT(user_id) DO UPDATE SET " +
          columns
            .filter((k) => k !== "user_id")
            .map((k) => `${k}=excluded.${k}`)
            .join(",")
        : "";
    statements.push(
      sql(
        c.env.DB,
        `INSERT INTO ${table}(${columns.join(",")}) VALUES(${columns.map(() => "?").join(",")})${suffix}`,
        ...columns.map((k) => record[k] ?? null),
      ),
    );
  }
  statements.push(
    sql(
      c.env.DB,
      "UPDATE restore_state SET row_offset=row_offset+? WHERE id=1",
      chunk.length,
    ),
    sql(c.env.DB, "DELETE FROM transaction_guards"),
  );
  await c.env.DB.batch(statements);
  return c.json({
    offset: state.row_offset + chunk.length,
    done: state.row_offset + chunk.length >= records.length,
  });
});

operationsRoutes.post("/operations/restore/:id/media", async (c) => {
  const { snapshot } = await restoreSnapshot(c.env, c.req.param("id")),
    objectKey = c.req.query("key"),
    entry = snapshot.media.find((m) => m.key === objectKey);
  if (!entry)
    throw new Problem(
      422,
      "RESTORE_MEDIA",
      "El archivo no pertenece a este respaldo.",
    );
  const buffer = await c.req.arrayBuffer();
  if (
    buffer.byteLength !== entry.size ||
    (await digest(buffer)) !== entry.checksum
  )
    throw new Problem(
      422,
      "RESTORE_CHECKSUM",
      "La suma de verificación no coincide.",
    );
  await c.env.BUCKET.put(entry.key, buffer, {
    httpMetadata: { contentType: "image/png" },
    customMetadata: { checksum: entry.checksum },
  });
  return c.json({ ok: true });
});

operationsRoutes.post("/operations/restore/:id/finish", async (c) => {
  const { state, snapshot } = await restoreSnapshot(c.env, c.req.param("id")),
    count = backupTables.reduce(
      (sum, t) => sum + (snapshot.tables[t]?.length ?? 0),
      0,
    );
  if (state.row_offset !== count)
    throw new Problem(
      409,
      "RESTORE_INCOMPLETE",
      "Todavía faltan registros por restaurar.",
    );
  for (const media of snapshot.media) {
    const object = await c.env.BUCKET.head(media.key);
    if (
      !object ||
      object.size !== media.size ||
      object.customMetadata?.checksum !== media.checksum
    )
      throw new Problem(
        409,
        "RESTORE_MEDIA_INCOMPLETE",
        "Faltan archivos o sus verificaciones no coinciden.",
      );
  }
  const check = await integrity(c.env.DB);
  if (!check.ok)
    throw new Problem(
      409,
      "RESTORE_INTEGRITY",
      "La restauración no pasó la conciliación.",
    );
  await c.env.DB.batch([
    sql(
      c.env.DB,
      "UPDATE store_config SET maintenance_mode=1,version=version+1 WHERE id=1",
    ),
    sql(
      c.env.DB,
      "DELETE FROM restore_state WHERE id=1 AND job_id=?",
      state.job_id,
    ),
    sql(
      c.env.DB,
      "INSERT INTO operational_checks VALUES(?,?,?,?)",
      uid(),
      "RESTORE",
      JSON.stringify(check),
      now(),
    ),
  ]);
  await c.env.BUCKET.delete(state.snapshot_key).catch(() => {});
  return c.json({ ok: true, integrity: check, maintenance_mode: true });
});

operationsRoutes.post("/operations/maintenance", async (c) =>
  c.json(await maintenance(c.env)),
);

operationsRoutes.get("/operations/backups/:id/manifest", async (c) => {
  const snapshot = await readSnapshot(c.env, c.req.param("id"));
  return c.json({
    version: snapshot.version,
    created_at: snapshot.created_at,
    source_installation: snapshot.source_installation,
    media: snapshot.media.map(({ key, checksum, size }) => ({
      key,
      checksum,
      size,
    })),
  });
});

operationsRoutes.get("/operations/backups/:id/download", async (c) => {
  const run = await one(
    c.env.DB,
    "SELECT * FROM backup_runs WHERE id=? AND status='COMPLETED'",
    c.req.param("id"),
  );
  if (!run) throw new Problem(404, "NOT_FOUND", "Respaldo no disponible.");
  const object = await c.env.BUCKET.get(run.object_key);
  if (!object) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Checksum-SHA256": run.checksum,
    },
  });
});

operationsRoutes.get("/operations/backups/:id/media", async (c) => {
  const snapshot = await readSnapshot(c.env, c.req.param("id")),
    entry = snapshot.media.find((m) => m.key === c.req.query("key"));
  if (!entry) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  const object = await c.env.BUCKET.get(entry.backup_key);
  if (!object) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      "Cache-Control": "no-store",
      "X-Checksum-SHA256": entry.checksum,
    },
  });
});
