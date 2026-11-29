import { mkdir } from "node:fs/promises";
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
    INSTALLATION_ID,
    LOCAL_DEMO,
  } = source;
  return {
    SETUP_TOKEN,
    AUTH_SECRET,
    BACKUP_SECRET,
    OPERATIONS_SECRET,
    TRACKING_SECRET,
    INSTALLATION_ID,
    LOCAL_DEMO,
  };
}
export async function openStore(options: {
  dataDir: string;
  assetsDir?: string;
  migrationsDir?: string;
  migrate?: boolean;
  secrets?: StoreSecrets;
}) {
  const root = resolve(options.dataDir);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const db = new SqliteDatabase(join(root, "store.sqlite"));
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
