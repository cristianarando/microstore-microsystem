import { copyExternal } from "./external-copy";
import { Problem, type Bindings } from "../../core/contracts";
import { seal, sealBytes, unseal } from "../../core/crypto";
import { guard, hash, now, one, rows, sql, uid } from "../../core/db";
import {
  backupFiles,
  SNAPSHOT_VERSION,
  backupTables,
  digest,
  integrity,
  schema,
  VERSION,
  type Snapshot,
  type TablePart,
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
        for (const file of backupFiles(snap)) keptMedia.add(file.backup_key);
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
              for (const media of backupFiles(snap)) {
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

async function collectSnapshot(env: Bindings, runId: string, createdKeys: Set<string>) {
  return env.DB.withReadSnapshot(async (db) => {
    if (!(await integrity(db)).recoverable)
      throw new Problem(409, "BACKUP_INTEGRITY", "Revisa la conciliación antes de crear otro respaldo.");

    const parts: TablePart[] = [];
    const snapshot: Snapshot = {
      version: SNAPSHOT_VERSION,
      schema: await schema(db),
      created_at: now(),
      source_installation: env.INSTALLATION_ID ?? "microstore",
      tables: {},
      parts,
      media: [],
    };
    const mediaKeys = new Map<string, boolean>();
    for (const table of backupTables) {
      if (!snapshot.schema[table]) continue;
      let records: Record<string, any>[] = [];
      let bytes = 0;
      let cursor = 0;
      let partNumber = 0;
      const flushPart = async () => {
        const key = `parts/${table}-${partNumber++}.enc`;
        const backupKey = `backups/${runId}/${key}`;
        const encrypted = await seal(JSON.stringify(records), env.BACKUP_SECRET, key);
        createdKeys.add(backupKey);
        await env.BUCKET.put(backupKey, encrypted);
        parts.push({
          table,
          key,
          backup_key: backupKey,
          count: records.length,
          size: Buffer.byteLength(encrypted),
          checksum: await hash(encrypted),
        });
        records = [];
        bytes = 0;
      };

      while (true) {
        const page = await rows(db,
          `SELECT rowid AS _backup_rowid,* FROM ${table} WHERE rowid>? ORDER BY rowid LIMIT 200`,
          cursor,
        );
        if (!page.length) break;
        for (const record of page) {
          cursor = record._backup_rowid;
          delete record._backup_rowid;
          const size = Buffer.byteLength(JSON.stringify(record));
          if (records.length && (records.length >= 500 || bytes + size > 128 * 1024))
            await flushPart();
          records.push(record);
          bytes += size;
          if (table === "attachments") mediaKeys.set(record.object_key, true);
          if (table === "products" && record.image_key) mediaKeys.set(record.image_key, false);
          if (table === "store_config") {
            for (const key of [record.logo_key, record.qr_key])
              if (key) mediaKeys.set(key, false);
          }
        }
      }
      if (partNumber) await flushPart();
      else snapshot.tables[table] = records;
    }
    const previousReceipts = new Map<string, Snapshot["media"][number]>();
    if (mediaKeys.size && [...mediaKeys.values()].includes(true)) {
      const previous = await one(db, "SELECT id FROM backup_runs WHERE status='COMPLETED' ORDER BY created_at DESC,rowid DESC LIMIT 1");
      if (previous) {
        // A missing historical snapshot or a rotated key must not prevent a fresh copy.
        const prior = await readSnapshot(env, previous.id).catch(() => null);
        for (const receipt of prior?.media ?? [])
          if (receipt.plaintext) previousReceipts.set(receipt.key, receipt);
      }
    }
    for (const [key, privateReceipt] of mediaKeys) {
      const object = await env.BUCKET.get(key);
      if (!object) throw new Problem(409, "MISSING_MEDIA", "Falta un archivo del respaldo.");
      const original = await object.arrayBuffer();
      const originalChecksum = await digest(original);
      const prior = previousReceipts.get(key);
      if (privateReceipt && prior?.plaintext?.checksum === originalChecksum) {
        const retained = await env.BUCKET.head(prior.backup_key);
        if (retained?.size === prior.size && retained.customMetadata?.checksum === prior.checksum) {
          snapshot.media.push(prior);
          continue;
        }
      }
      const bytes = privateReceipt
        ? await sealBytes(original, env.BACKUP_SECRET, "backup-receipt:" + key)
        : original;
      const checksum = privateReceipt ? await digest(bytes) : originalChecksum;
      const backupKey = privateReceipt
        ? `backups/${runId}/receipts/${checksum}`
        : `backups/media/${checksum}`;
      if (privateReceipt) createdKeys.add(backupKey);
      if (privateReceipt || !(await env.BUCKET.head(backupKey)))
        await env.BUCKET.put(backupKey, bytes, { customMetadata: { checksum } });
      snapshot.media.push({
        key, backup_key: backupKey, checksum, size: bytes.byteLength,
        ...(privateReceipt && { plaintext: { checksum: originalChecksum, size: original.byteLength } }),
      });
    }
    return snapshot;
  });
}

export async function createBackup(env: Bindings, runId: string) {
  const createdKeys = new Set<string>();
  let localComplete=false;
  try {
    const snapshot = await collectSnapshot(env, runId, createdKeys);
    const encrypted = await seal(
        JSON.stringify(snapshot),
        env.BACKUP_SECRET,
        "microstore-backup-v1",
      ),
      objectKey = `backups/${runId}/snapshot.enc`,
      checksum = await hash(encrypted);
    createdKeys.add(objectKey);
    await env.BUCKET.put(objectKey, encrypted, {
      httpMetadata: { contentType: "application/octet-stream" },
      customMetadata: { checksum },
    });
    await sql(
      env.DB,
      "UPDATE backup_runs SET status='COMPLETED',object_key=?,checksum=?,byte_size=?,completed_at=? WHERE id=?",
      objectKey,
      checksum,
      Buffer.byteLength(encrypted) + (snapshot.parts ?? []).reduce((sum, part) => sum + part.size, 0),
      now(),
      runId,
    ).run();
    localComplete=true;
    let external:"NOT_CONFIGURED"|"FAILED"|"COMPLETED"="NOT_CONFIGURED";
    if (env.EXTERNAL_BACKUP_DIR) {
      await sql(env.DB,"INSERT INTO external_copies VALUES(?,'RUNNING',?)",runId,now()).run();
      external="FAILED";
      for(let attempt=0;attempt<2;attempt++){
        try{
          await copyExternal(env,runId,snapshot,encrypted,checksum);
          external="COMPLETED";
          break;
        } catch {
          if(attempt===0) await new Promise(resolve=>setTimeout(resolve,1000));
        }
      }
      await sql(env.DB,"UPDATE external_copies SET status=?,recorded_at=? WHERE run_id=?",external,now(),runId).run();
    }
    await pruneBackups(env).catch(() => {});
    return { id: runId, status: "COMPLETED", checksum, external };
  } catch (error) {
    if(localComplete) throw error;
    for (const key of createdKeys) await env.BUCKET.delete(key).catch(() => {});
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
