import { z } from "zod";
import { Problem, type AppEnv, type Bindings } from "../../core/contracts";
import { unseal, unsealBytes } from "../../core/crypto";
import { guard, hash, now, one, sql, uid } from "../../core/db";
import { closeStoreEvents } from "../../core/events";
import {
  backupTables,
  digest,
  integrity,
  schema,
  snapshotRows,
  type Snapshot,
} from "./integrity";
import type { Context } from "hono";
import { validateSnapshot } from "./snapshot-compatibility";

async function restoreSnapshot(env: Bindings, jobId: string) {
  const state = await one(
    env.DB,
    "SELECT * FROM restore_state WHERE id=1 AND job_id=?",
    jobId,
  );
  if (!state)
    throw new Problem(404, "RESTORE_NOT_FOUND", "Restauración no disponible.");
  const object = await env.BUCKET.get(state.snapshot_key);
  if (!object)
    throw new Problem(
      409,
      "RESTORE_INVALID",
      "Falta el respaldo de restauración.",
    );
  return {
    state,
    snapshot: JSON.parse(
      await unseal(
        await object.text(),
        env.BACKUP_SECRET,
        "microstore-backup-v1",
      ),
    ) as Snapshot,
  };
}

export async function startRestore(c: Context<AppEnv>) {
  const body = z
    .object({
      snapshot: z.string().max(12_000_000),
      expected_source: z.string().min(1).max(200),
      supports_parts: z.boolean().optional(),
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
  validateSnapshot(snapshot, await schema(c.env.DB), body.expected_source);
  if (snapshot.parts?.length && !body.supports_parts)
    throw new Problem(
      409,
      "RESTORE_CLIENT_VERSION",
      "Actualiza la herramienta de restauración para cargar las partes de la base.",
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
    rows: snapshotRows(snapshot),
    parts: (snapshot.parts ?? []).map(({ key, checksum, size }) => ({
      key,
      checksum,
      size,
    })),
    media: snapshot.media.map(({ key, checksum, size }) => ({
      key,
      checksum,
      size,
    })),
  });
}

export async function restoreRows(c: Context<AppEnv>) {
  const { state, snapshot } = await restoreSnapshot(c.env, c.req.param().id);
  // Apply tables in foreign-key order, including the embedded rows of v1 backups.
  let offset: number = state.row_offset;
  let chunk: { table: string; record: Record<string, any> }[] = [];
  for (const table of backupTables) {
    const inline = snapshot.tables[table] ?? [];
    if (offset < inline.length) {
      chunk = inline
        .slice(offset, offset + 100)
        .map((record) => ({ table, record }));
      break;
    }
    offset -= inline.length;
    for (const part of snapshot.parts ?? []) {
      if (part.table !== table) continue;
      if (offset >= part.count) {
        offset -= part.count;
        continue;
      }
      const object = await c.env.BUCKET.get(
        `restore/${state.job_id}/${part.key}`,
      );
      if (!object)
        throw new Problem(
          409,
          "RESTORE_PART_MISSING",
          "Falta una parte de la base de datos.",
        );
      const encrypted = await object.text();
      if ((await hash(encrypted)) !== part.checksum)
        throw new Problem(
          422,
          "RESTORE_CHECKSUM",
          "La parte no coincide con el respaldo.",
        );
      const records = JSON.parse(
        await unseal(encrypted, c.env.BACKUP_SECRET, part.key),
      );
      if (!Array.isArray(records) || records.length !== part.count)
        throw new Problem(
          422,
          "RESTORE_INVALID",
          "La parte tiene una cantidad de registros incorrecta.",
        );
      chunk = records.slice(offset).map((record) => ({ table, record }));
      break;
    }
    if (chunk.length) break;
  }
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
        : table === "branches"
          ? " ON CONFLICT(id) DO UPDATE SET " +
            columns
              .filter((k) => k !== "id")
              .map((k) => k + "=excluded." + k)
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
    done: state.row_offset + chunk.length >= snapshotRows(snapshot),
  });
}

export async function restoreMedia(c: Context<AppEnv>) {
  const { state, snapshot } = await restoreSnapshot(c.env, c.req.param().id),
    objectKey = c.req.query("key"),
    part = snapshot.parts?.find((p) => p.key === objectKey),
    media = snapshot.media.find((m) => m.key === objectKey),
    entry = part ?? media;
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
  if (part) {
    await c.env.BUCKET.put(`restore/${state.job_id}/${part.key}`, buffer);
    return c.json({ ok: true });
  }
  const plain = media?.plaintext;
  const bytes = plain
    ? await unsealBytes(
        buffer,
        c.env.BACKUP_SECRET,
        "backup-receipt:" + entry.key,
      )
    : buffer;
  if (
    plain &&
    (bytes.byteLength !== plain.size ||
      (await digest(bytes)) !== plain.checksum)
  )
    throw new Problem(
      422,
      "RESTORE_CHECKSUM",
      "El comprobante no coincide con el respaldo.",
    );
  await c.env.BUCKET.put(entry.key, bytes, {
    httpMetadata: { contentType: "image/png" },
    customMetadata: { checksum: plain?.checksum ?? entry.checksum },
  });
  return c.json({ ok: true });
}

export async function finishRestore(c: Context<AppEnv>) {
  const { state, snapshot } = await restoreSnapshot(c.env, c.req.param().id),
    count = snapshotRows(snapshot);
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
      object.size !== (media.plaintext ?? media).size ||
      object.customMetadata?.checksum !== (media.plaintext ?? media).checksum
    )
      throw new Problem(
        409,
        "RESTORE_MEDIA_INCOMPLETE",
        "Faltan archivos o sus verificaciones no coinciden.",
      );
  }
  if (!snapshot.schema.branches) {
    // Reconstruct the same historic grants and register links as the in-place upgrade.
    await c.env.DB.batch([
      sql(
        c.env.DB,
        "INSERT OR IGNORE INTO staff_branches SELECT id,'principal' FROM users",
      ),
      sql(
        c.env.DB,
        `UPDATE orders SET session_id=COALESCE(
        (SELECT session_id FROM cash_movements m WHERE m.type='SALE' AND m.source_id=orders.id),
        (SELECT s.id FROM cash_sessions s WHERE s.user_id=orders.actor_id AND s.opened_at<=orders.created_at
          AND (s.closed_at IS NULL OR s.closed_at>=orders.created_at) ORDER BY s.opened_at DESC LIMIT 1)
      ) WHERE channel='POS' AND session_id IS NULL`,
      ),
    ]);
  }
  const check = await integrity(c.env.DB);
  if (!check.recoverable)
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
  for (const part of snapshot.parts ?? [])
    await c.env.BUCKET.delete(`restore/${state.job_id}/${part.key}`).catch(
      () => {},
    );
  return c.json({ ok: true, integrity: check, maintenance_mode: true });
}
