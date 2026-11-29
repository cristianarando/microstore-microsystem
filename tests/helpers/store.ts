import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../../src/runtime/store";

type Options = Parameters<typeof openStore>[0];
export async function testStore(secrets: Options["secrets"] = {}, migrate = true) {
  const root = await mkdtemp(join(tmpdir(), "microstore-test-"));
  const assetsDir = join(root, "client");
  try {
    await mkdir(assetsDir);
    await writeFile(join(assetsDir, "index.html"), '<!doctype html><html lang="es-BO"><head><title>Microstore</title><meta name="description" content="base"/></head><body><div id="root"></div></body></html>');
    const store = await openStore({ dataDir: join(root, "data"), assetsDir, secrets, migrate });
    return {
      ...store,
      async close() {
        try { await store.close(); }
        finally { await rm(root, { recursive: true, force: true }); }
      },
    };
  } catch (error) {
    await rm(root, { recursive: true, force: true });
    throw error;
  }
}
export type TestStore = Awaited<ReturnType<typeof testStore>>;
