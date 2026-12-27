import { constants } from "node:fs";
import { lstat, mkdir, open } from "node:fs/promises";
import { join, resolve } from "node:path";
import app from "../server/index";
import type { Bindings } from "../server/core/contracts";
import { closeStoreEvents } from "../server/core/events";
import { SqliteDatabase } from "./database";
import { ClientAssets } from "./assets";
import { FileObjects } from "./objects";

export type StoreSecrets = Partial<
  Pick<
    Bindings,
    | "SETUP_TOKEN"
    | "AUTH_SECRET"
    | "BACKUP_SECRET"
    | "OPERATIONS_SECRET"
    | "TRACKING_SECRET"
    | "TRACKING_RETENTION_DAYS"
    | "EXTERNAL_BACKUP_DIR"
    | "INSTALLATION_ID"
    | "LOCAL_DEMO"
  >
>;
export function environmentSecrets(source: NodeJS.ProcessEnv): StoreSecrets {
  const {
    SETUP_TOKEN,
    AUTH_SECRET,
    BACKUP_SECRET,
    OPERATIONS_SECRET,
    TRACKING_SECRET,
    EXTERNAL_BACKUP_DIR,
    INSTALLATION_ID,
    LOCAL_DEMO,
  } = source;
  const retention=source.TRACKING_RETENTION_DAYS;
  if (retention!==undefined && (!/^\d+$/.test(retention) || Number(retention)<1 || Number(retention)>3650))
    throw new Error("TRACKING_RETENTION_DAYS must be a whole number from 1 to 3650.");
  return {
    TRACKING_RETENTION_DAYS: retention===undefined ? undefined : Number(retention),
    SETUP_TOKEN,
    AUTH_SECRET,
    BACKUP_SECRET,
    OPERATIONS_SECRET,
    TRACKING_SECRET,
    EXTERNAL_BACKUP_DIR,
    INSTALLATION_ID,
    LOCAL_DEMO,
  };
}
async function prepareDatabase(root: string) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const filename = join(root, "store.sqlite");
  if (process.getuid) {
    const owner = process.getuid();
    const dir = await lstat(root);
    if (!dir.isDirectory() || dir.uid !== owner || (dir.mode & 0o077) !== 0)
      throw new Error("DATA_DIR must be a private directory owned by the service account (mode 0700).");
    for (const suffix of ["", "-wal", "-shm", "-journal"]) {
      const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
      const file = await open(filename + suffix, flags | (suffix ? 0 : constants.O_CREAT), 0o600)
        .catch((error: NodeJS.ErrnoException) => {
          if (suffix && error.code === "ENOENT") return null;
          throw error;
        });
      if (!file) continue;
      try {
        const info = await file.stat();
        if (!info.isFile() || info.uid !== owner || info.nlink !== 1)
          throw new Error("SQLite storage must use private files owned by the service account.");
        if (info.mode & 0o077) await file.chmod(0o600);
      } finally {
        await file.close();
      }
    }
  }
  return filename;
}

export async function openStore(options: {
  dataDir: string;
  assetsDir?: string;
  migrationsDir?: string;
  migrate?: boolean;
  secrets?: StoreSecrets;
}) {
  const root = resolve(options.dataDir);
  const db = new SqliteDatabase(await prepareDatabase(root));
  try {
    if (options.migrate !== false)
      db.migrate(resolve(options.migrationsDir ?? "drizzle"));
  } catch (error) {
    db.close();
    throw error;
  }
  const pending = new Set<Promise<unknown>>();
  const env: Bindings = {
    ...options.secrets,
    DB: db,
    BUCKET: new FileObjects(join(root, "objects")),
    ASSETS: new ClientAssets(resolve(options.assetsDir ?? "dist/client")),
    CLIENT_IP: "127.0.0.1",
    runInBackground(task) {
      pending.add(task);
      void task
        .catch(() => console.error("A background store task failed"))
        .finally(() => pending.delete(task));
    },
  };
  let closed = false;
  return {
    env,
    fetch(request: Request, clientIp = "127.0.0.1") {
      return app.fetch(request, { ...env, CLIENT_IP: clientIp });
    },
    async close() {
      if (closed) return;
      closed = true;
      closeStoreEvents(db);
      while (pending.size) await Promise.allSettled(pending);
      db.close();
    },
  };
}
export type Store = Awaited<ReturnType<typeof openStore>>;
