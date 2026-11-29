import { Problem, type Bindings } from "../../core/contracts";
import { seal, unseal } from "../../core/crypto";
import { guard, hash, now, one, rows, sql, uid } from "../../core/db";
import {
  auditRevision,
  backupTables,
  digest,
  integrity,
  schema,
  VERSION,
  type Snapshot,
} from "./integrity";

export async function pruneBackups(env: Bindings, keep = 14) {
  const staleCompleted = await rows<{ id: string; object_key: string | null }>(
    env.DB,
    "SELECT id,object_key FROM backup_runs WHERE status='COMPLETED' ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?",
    keep,
  );
  const failedCutoff = new Date(Date.now() - 14 * 86400000).toISOString();
  const staleFailed = await rows<{ id: string }>(
    env.DB,
    "SELECT id FROM backup_runs WHERE status='FAILED' AND created_at<?",
    failedCutoff,
  );
  if (staleCompleted.length && env.BACKUP_SECRET) {
    const keptRuns = await rows<{ object_key: string }>(
      env.DB,
      "SELECT object_key FROM backup_runs WHERE status='COMPLETED' AND object_key IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT ?",
      keep,
    );
    const keptMedia = new Set<string>();
    let canPruneMedia = true;
    for (const run of keptRuns) {
      try {
        const object = await env.BUCKET.get(run.object_key);
        if (!object) {
          canPruneMedia = false;
          break;
        }
        const snap = JSON.parse(
          await unseal(
            await object.text(),
            env.BACKUP_SECRET,
            "microstore-backup-v1",
          ),
        ) as Snapshot;
        for (const media of snap.media) keptMedia.add(media.backup_key);
      } catch {
        canPruneMedia = false;
        break;
      }
    }
    for (const run of staleCompleted) {
      if (run.object_key) {
        if (canPruneMedia) {
          try {
            const object = await env.BUCKET.get(run.object_key);
            if (object) {
              const snap = JSON.parse(
                await unseal(
                  await object.text(),
                  env.BACKUP_SECRET,
                  "microstore-backup-v1",
                ),
              ) as Snapshot;
              for (const media of snap.media) {
                if (!keptMedia.has(media.backup_key))
                  await env.BUCKET.delete(media.backup_key).catch(() => {});
              }
            }
          } catch {}
        }
        await env.BUCKET.delete(run.object_key).catch(() => {});
      }
      await sql(env.DB, "DELETE FROM backup_runs WHERE id=?", run.id).run();
    }
  }
  for (const run of staleFailed)
    await sql(env.DB, "DELETE FROM backup_runs WHERE id=?", run.id).run();
}

export async function createBackup(env: Bindings, runId: string) {
  try {
    let snapshot: Snapshot | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const revision = await auditRevision(env.DB);
      if (!(await integrity(env.DB)).ok) {
        throw new Problem(
          409,
          "BACKUP_INTEGRITY",
          "La conciliación detectó diferencias. Revisa la integridad antes de crear otro respaldo.",
        );
      }
      const candidate: Snapshot = {
        version: VERSION,
        schema: await schema(env.DB),
        created_at: now(),
        source_installation: env.INSTALLATION_ID ?? "microstore",
        tables: {},
        media: [],
      };
      let count = 0,
        bytes = 0;
      for (const table of backupTables) {
        const collected: Record<string, any>[] = [];
        let cursor = 0;
        while (true) {
          const page = await rows(
            env.DB,
            `SELECT rowid AS _backup_rowid,* FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT 200`,
            cursor,
          );
          if (!page.length) break;
          cursor = page[page.length - 1]._backup_rowid;
          for (const record of page) {
            delete record._backup_rowid;
            collected.push(record);
            count++;
            bytes += new TextEncoder().encode(
              JSON.stringify(record),
            ).byteLength;
          }
          if (count > 50000 || bytes > 8_000_000)
            throw new Problem(
              409,
              "BACKUP_TOO_LARGE",
              "Esta tienda supera el límite de la copia portátil. Realiza una copia completa del directorio de datos con el servidor detenido.",
            );
        }
        candidate.tables[table] = collected;
      }
      const mediaKeys = new Set<string>();
      for (const p of candidate.tables.products)
        if (p.image_key) mediaKeys.add(p.image_key);
      for (const config of candidate.tables.store_config)
        for (const field of ["logo_key", "qr_key"])
          if (config[field]) mediaKeys.add(config[field]);
      for (const attachment of candidate.tables.attachments)
        mediaKeys.add(attachment.object_key);
      for (const objectKey of mediaKeys) {
        const object = await env.BUCKET.get(objectKey);
        if (!object) throw new Error("MISSING_MEDIA");
        const buffer = await object.arrayBuffer(),
          checksum = await digest(buffer),
          backupKey = `backups/media/${checksum}`;
        if (!(await env.BUCKET.head(backupKey))) {
          await env.BUCKET.put(backupKey, buffer, {
            httpMetadata: object.httpMetadata,
            customMetadata: { checksum },
          });
        }
        candidate.media.push({
          key: objectKey,
          backup_key: backupKey,
          checksum,
          size: buffer.byteLength,
        });
      }
      if (revision === (await auditRevision(env.DB))) {
        snapshot = candidate;
        break;
      }
    }
    if (!snapshot) throw new Error("CONCURRENT_WRITES");
    const encrypted = await seal(
        JSON.stringify(snapshot),
        env.BACKUP_SECRET,
        "microstore-backup-v1",
      ),
      objectKey = `backups/${runId}/snapshot.enc`,
      checksum = await hash(encrypted);
    await env.BUCKET.put(objectKey, encrypted, {
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { checksum },
    });
    await sql(
      env.DB,
      "UPDATE backup_runs SET status='COMPLETED',object_key=?,checksum=?,byte_size=?,completed_at=? WHERE id=?",
      objectKey,
      checksum,
      new TextEncoder().encode(encrypted).byteLength,
      now(),
      runId,
    ).run();
    await pruneBackups(env).catch(() => {});
    return { id: runId, status: "COMPLETED", checksum };
  } catch (error) {
    await sql(
      env.DB,
      "UPDATE backup_runs SET status='FAILED',error_code=?,completed_at=? WHERE id=?",
      error instanceof Problem ? error.code : "BACKUP_FAILED",
      now(),
      runId,
    ).run();
    throw error;
  }
}

export async function beginBackup(env: Bindings) {
  if (!env.BACKUP_SECRET)
    throw new Problem(
      503,
      "BACKUP_NOT_CONFIGURED",
      "La clave de respaldo no está configurada.",
    );
  const id = uid();
  const cutoff = new Date(Date.now() - 3600000).toISOString();
  await env.DB.batch([
    sql(
      env.DB,
      "UPDATE backup_runs SET status='FAILED',error_code='INTERRUPTED',completed_at=? WHERE status='RUNNING' AND created_at<=?",
      now(),
      cutoff,
    ),
    guard(
      env.DB,
      "NOT EXISTS(SELECT 1 FROM backup_runs WHERE status='RUNNING' AND created_at>?)",
      cutoff,
    ),
    sql(
      env.DB,
      "INSERT INTO backup_runs(id,status,created_at,source_version) VALUES(?,'RUNNING',?,?)",
      id,
      now(),
      VERSION,
    ),
    sql(env.DB, "DELETE FROM transaction_guards"),
  ]);
  return id;
}

export async function readSnapshot(env: Bindings, id: string) {
  const record = await one(
    env.DB,
    "SELECT object_key FROM backup_runs WHERE id=? AND status='COMPLETED'",
    id,
  );
  if (!record) throw new Problem(404, "NOT_FOUND", "Respaldo no disponible.");
  const object = await env.BUCKET.get(record.object_key);
  if (!object) throw new Problem(404, "NOT_FOUND", "Respaldo no disponible.");
  return JSON.parse(
    await unseal(
      await object.text(),
      env.BACKUP_SECRET,
      "microstore-backup-v1",
    ),
  ) as Snapshot;
}
