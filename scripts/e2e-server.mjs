import { openStore, listenStore } from "../dist/server/index.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const dataDir = await mkdtemp(join(tmpdir(), "microstore-browser-"));
const store = await openStore({dataDir, secrets: {
  SETUP_TOKEN: "browser-setup-fixture", TRACKING_SECRET: "browser-tracking-secret-isolated-fixture-32",
  AUTH_SECRET: "browser-auth-secret-isolated-fixture-32", BACKUP_SECRET: "browser-backup-secret-isolated-fixture-32",
  OPERATIONS_SECRET: "browser-operations-secret-isolated-fixture-32", INSTALLATION_ID: "browser-acceptance",
}});
const server = await listenStore(store, {port: 8789});
console.log("Isolated acceptance server ready at " + server.url);
async function close() {
  await server.close();
  await rm(dataDir, {recursive:true,force:true});
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
