import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { runDailyTasks } from "../server/index";
import { environmentSecrets, openStore } from "./store";
import { listenStore } from "./http";
export { openStore, listenStore };
async function main() {
  const env = process.env;
  const secrets = environmentSecrets(env);
  const migrateOnly = process.argv.includes("--migrate");
  if (!migrateOnly) {
    for (const value of [
      secrets.AUTH_SECRET,
      secrets.TRACKING_SECRET,
      secrets.BACKUP_SECRET,
      secrets.OPERATIONS_SECRET,
    ]) {
      if (!value || value.length < 32)
        throw new Error(
          "Set independent deployment secrets or run npm run setup:env for a new installation.",
        );
    }
    if (!secrets.INSTALLATION_ID)
      throw new Error("Set INSTALLATION_ID for this store.");
  }
  const store = await openStore({ dataDir: env.DATA_DIR || "data", secrets });
  if (migrateOnly) {
    await store.close();
    console.log("SQLite migrations applied.");
    return;
  }
  const server = await listenStore(store, {
    host: env.HOST,
    port: Number(env.PORT || 3000),
    publicOrigin: env.PUBLIC_ORIGIN,
    trustProxyIp: env.TRUST_PROXY_IP,
  });
  console.log("Microstore listening at " + server.url);
  let running = false;
  // 07:00 UTC is 03:00 in Bolivia. Catch up on startup if the last backup is overdue.
  let scheduledPending = false;
  function daily(trigger: "scheduled" | "startup" = "scheduled") {
    if (running) {
      scheduledPending = true;
      return;
    }
    running = true;
    store.env.runInBackground(
      runDailyTasks(store.env, trigger)
        .catch((error) =>
          console.error("Daily maintenance failed:", error.message),
        )
        .finally(() => {
          running = false;
          if (scheduledPending && !stopping) {
            scheduledPending = false;
            daily();
          }
        }),
    );
  }
  let timer: NodeJS.Timeout;
  function schedule() {
    const next = new Date();
    next.setUTCHours(7, 0, 0, 0);
    if (next.getTime() <= Date.now()) next.setUTCDate(next.getUTCDate() + 1);
    timer = setTimeout(() => {
      daily();
      schedule();
    }, next.getTime() - Date.now());
  }
  let stopping = false;
  daily("startup");
  schedule();
  async function stop() {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    await server.close();
  }
  process.once("SIGTERM", stop);
  process.once("SIGINT", stop);
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
