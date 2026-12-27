import { Hono } from "hono";
import { authorize, Problem, type AppEnv } from "../../core/contracts";
import { hash, one, rows } from "../../core/db";
import { beginBackup, createBackup } from "./backup";
import { integrity, VERSION } from "./integrity";
import { maintenance } from "./maintenance";
import {
  backupManifest,
  downloadSnapshot,
  downloadMedia,
} from "./backup-downloads";
import {
  startRestore,
  restoreRows,
  restoreMedia,
  finishRestore,
} from "./restore";

export const operationsRoutes = new Hono<AppEnv>();

operationsRoutes.get("/admin/backups", async (c) => {
  authorize(c.get("user"), "owner");
  return c.json({
    available: !!c.env.BACKUP_SECRET,
    release: VERSION,
    last_local: await one(
      c.env.DB,
      "SELECT completed_at FROM backup_runs WHERE status='COMPLETED' ORDER BY completed_at DESC LIMIT 1",
    ),
    last_restore: await one(
      c.env.DB,
      "SELECT created_at FROM operational_checks WHERE kind='RESTORE' ORDER BY created_at DESC LIMIT 1",
    ),
    external: c.env.EXTERNAL_BACKUP_DIR
      ? {
          last: await one(
            c.env.DB,
            "SELECT * FROM external_copies ORDER BY recorded_at DESC LIMIT 1",
          ),
          last_valid: await one(
            c.env.DB,
            "SELECT recorded_at FROM external_copies WHERE status='COMPLETED' ORDER BY recorded_at DESC LIMIT 1",
          ),
        }
      : null,
    runs: await rows(
      c.env.DB,
      "SELECT r.*,e.status AS external_status, ((r.status='RUNNING' OR e.status='RUNNING') AND julianday(r.created_at)>julianday('now','-1 hour')) AS running FROM backup_runs r LEFT JOIN external_copies e ON e.run_id=r.id ORDER BY r.created_at DESC LIMIT 100",
    ),
  });
});

operationsRoutes.post("/admin/backups", async (c) => {
  authorize(c.get("user"), "owner");
  const id = await beginBackup(c.env);
  c.env.runInBackground(createBackup(c.env, id));
  return c.json({ id, status: "RUNNING" }, 202);
});

operationsRoutes.get("/admin/backups/:id/download", (c) => {
  authorize(c.get("user"), "owner");
  return downloadSnapshot(c, true);
});

operationsRoutes.get("/admin/backups/:id/media", (c) => {
  authorize(c.get("user"), "owner");
  return downloadMedia(c);
});

operationsRoutes.get("/admin/backups/:id/manifest", (c) => {
  authorize(c.get("user"), "owner");
  return backupManifest(c);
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

operationsRoutes.post("/operations/restore/start", startRestore);

operationsRoutes.post("/operations/restore/:id/step", restoreRows);

operationsRoutes.post("/operations/restore/:id/media", restoreMedia);

operationsRoutes.post("/operations/restore/:id/finish", finishRestore);

operationsRoutes.post("/operations/maintenance", async (c) =>
  c.json(await maintenance(c.env)),
);

operationsRoutes.get("/operations/backups/:id/manifest", backupManifest);

operationsRoutes.get("/operations/backups/:id/download", (c) =>
  downloadSnapshot(c, false),
);

operationsRoutes.get("/operations/backups/:id/media", downloadMedia);
