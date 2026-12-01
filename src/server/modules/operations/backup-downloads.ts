import { Problem, type AppEnv } from "../../core/contracts";
import { one } from "../../core/db";
import { readSnapshot } from "./backup";
import { backupFiles } from "./integrity";
import type { Context } from "hono";

export async function backupManifest(c: Context<AppEnv>) {
  const snapshot = await readSnapshot(c.env, c.req.param().id);
  return c.json({
    version: snapshot.version,
    created_at: snapshot.created_at,
    source_installation: snapshot.source_installation,
    media: backupFiles(snapshot).map(({ key, checksum, size }) => ({
      key,
      checksum,
      size,
    })),
  });
}

export async function downloadSnapshot(
  c: Context<AppEnv>,
  attachment: boolean,
) {
  const run = await one(
    c.env.DB,
    "SELECT * FROM backup_runs WHERE id=? AND status='COMPLETED'",
    c.req.param().id,
  );
  if (!run) throw new Problem(404, "NOT_FOUND", "Respaldo no disponible.");
  const object = await c.env.BUCKET.get(run.object_key);
  if (!object) throw new Problem(404, "NOT_FOUND", "Archivo no disponible.");
  return new Response(object.body, {
    headers: {
      "Content-Type": "application/octet-stream",
      ...(attachment
        ? {
            "Content-Disposition": `attachment; filename="microstore-${run.id}.enc"`,
          }
        : {}),
      "Cache-Control": "no-store",
      "X-Checksum-SHA256": run.checksum,
    },
  });
}

export async function downloadMedia(c: Context<AppEnv>) {
  const snapshot = await readSnapshot(c.env, c.req.param().id),
    objectKey = c.req.query("key"),
    entry = backupFiles(snapshot).find((file) => file.key === objectKey);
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
}
