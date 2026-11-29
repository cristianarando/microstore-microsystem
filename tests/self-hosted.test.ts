import { spawn } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { listenStore } from "../src/runtime/http";
import { openStore } from "../src/runtime/store";
import {
  beginBackup,
  createBackup,
  maintenance,
} from "../src/server/modules/operations";
import { testStore } from "./helpers/store";

async function transfer(input: object) {
  const windows = process.platform === "win32";
  const child = spawn(
    windows ? "py" : "python3",
    [...(windows ? ["-3"] : []), "scripts/store-transfer.py"],
    { windowsHide: true },
  );
  let out = "",
    errors = "";
  child.stdout.on("data", (chunk) => {
    out += chunk;
  });
  child.stderr.on("data", (chunk) => {
    errors += chunk;
  });
  const result = new Promise<void>((resolve, reject) => {
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve() : reject(new Error(errors)),
    );
  });
  child.stdin.end(JSON.stringify(input));
  await result;
  return JSON.parse(out);
}

it("restores a saved pre-migration store and its media without the source, then survives a restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "microstore-transfer-"));
  const migrationsDir = join(root, "previous-migrations"),
    directory = join(root, "saved");
  const dataDir = join(root, "target");
  const secrets = {
    BACKUP_SECRET: crypto.randomUUID(),
    OPERATIONS_SECRET: crypto.randomUUID(),
    AUTH_SECRET: crypto.randomUUID(),
    TRACKING_SECRET: crypto.randomUUID(),
    INSTALLATION_ID: "previous-source",
    SETUP_TOKEN: crypto.randomUUID(),
  };
  const targetSecrets = {
    ...secrets,
    INSTALLATION_ID: "isolated-target",
    OPERATIONS_SECRET: crypto.randomUUID(),
  };
  const login = {
    email: "owner@example.org",
    password: "Local-recovery-test-2026",
  };
  async function post(url: string, path: string, body: object) {
    return fetch(url + "/api/v1" + path, {
      method: "POST",
      headers: { Origin: url, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }
  const logo = Uint8Array.from([2, 4, 8, 16]);
  let server: Awaited<ReturnType<typeof listenStore>> | undefined;
  try {
    await mkdir(migrationsDir);
    for (const name of (await readdir("drizzle")).filter((name) =>
      /^000[0-3]_.*\.sql$/.test(name),
    ))
      await copyFile(join("drizzle", name), join(migrationsDir, name));
    const source = await openStore({
      dataDir: join(root, "source"),
      migrationsDir,
      secrets,
    });
    server = await listenStore(source, { port: 0 });
    const setup = await post(server.url, "/auth/setup", {
      ...login,
      name: "Recovery Owner",
      store_name: "Tienda de prueba",
      token: secrets.SETUP_TOKEN,
    });
    expect(setup.ok).toBe(true);
    await source.env.BUCKET.put("brand.png", logo, {
      httpMetadata: { contentType: "image/png" },
    });
    await source.env.DB.prepare(
      "UPDATE store_config SET logo_key='brand.png' WHERE id=1",
    ).run();
    await source.env.DB.prepare(
      "INSERT INTO orders(id,code,channel,status,delivery_type,total,created_at) VALUES('old','QA-LEGACY','ONLINE','PENDING_CONFIRMATION','PICKUP',0,?)",
    )
      .bind(new Date().toISOString())
      .run();
    await transfer({
      source: { url: server.url, operations_secret: secrets.OPERATIONS_SECRET },
      directory,
    });
    await server.close();
    server = undefined;
    const manifest = JSON.parse(
      await readFile(join(directory, "manifest.json"), "utf8"),
    );
    expect(manifest.media).toHaveLength(1);
    const target = await openStore({ dataDir, secrets: targetSecrets });
    server = await listenStore(target, { port: 0 });
    const restored = await transfer({
      target: {
        url: server.url,
        operations_secret: targetSecrets.OPERATIONS_SECRET,
      },
      directory,
    });
    expect(restored.restoration).toMatchObject({
      ok: true,
      maintenance_mode: true,
      integrity: { ok: true },
    });
    expect(
      await target.env.DB.prepare("SELECT count(*) AS n FROM sessions").first(),
    ).toEqual({ n: 0 });
    await server.close();
    server = undefined;
    const reopened = await openStore({ dataDir, secrets: targetSecrets });
    server = await listenStore(reopened, { port: 0 });
    expect(
      await reopened.env.DB.prepare(
        "SELECT code,delivery_zone_name FROM orders",
      ).first(),
    ).toEqual({ code: "QA-LEGACY", delivery_zone_name: null });
    expect(
      new Uint8Array(
        await (await reopened.env.BUCKET.get("brand.png"))!.arrayBuffer(),
      ),
    ).toEqual(logo);
    expect((await post(server.url, "/auth/login", login)).status).toBe(200);
  } finally {
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
}, 45000);

it("expires more than one batch of pending orders and records each cancellation once", async () => {
  const store = await testStore();
  try {
    const db = store.env.DB;
    await db
      .prepare("INSERT INTO store_config(id,name) VALUES(1,'Maintenance test')")
      .run();
    const order = db.prepare(
      "INSERT INTO orders(id,code,channel,status,delivery_type,total,created_at) VALUES(?,?,'ONLINE',?,'PICKUP',0,'2020-01-01T00:00:00Z')",
    );
    await db.batch(
      Array.from({ length: 106 }, (_, i) =>
        order.bind(
          String(i),
          "MS-" + i,
          i === 105 ? "CONFIRMED" : "PENDING_CONFIRMATION",
        ),
      ),
    );
    for (let i = 0; i < 2; i++)
      expect((await maintenance(store.env)).ok).toBe(true);
    expect(
      await db.prepare("SELECT COUNT(*) AS n FROM order_history").first(),
    ).toEqual({ n: 105 });
    expect(
      await db
        .prepare(
          "SELECT COUNT(*) AS n FROM audit_logs WHERE action='pending-expired'",
        )
        .first(),
    ).toEqual({ n: 105 });
    expect(
      await db
        .prepare("SELECT COUNT(*) AS n FROM orders WHERE status='CANCELLED'")
        .first(),
    ).toEqual({ n: 105 });
    expect(
      await db.prepare("SELECT status FROM orders WHERE id='105'").first(),
    ).toEqual({ status: "CONFIRMED" });
  } finally {
    await store.close();
  }
});

it("keeps the last good snapshot when a later cash reconciliation fails", async () => {
  const store = await testStore({
    BACKUP_SECRET: crypto.randomUUID(),
    INSTALLATION_ID: "backup-check",
  });
  try {
    const db = store.env.DB;
    const good = await createBackup(store.env, await beginBackup(store.env));
    await db
      .prepare(
        "INSERT INTO users VALUES('operator','Operator','operator@example.org','unused','SELLER',1,?)",
      )
      .bind(new Date().toISOString())
      .run();
    await db
      .prepare(
        "INSERT INTO cash_sessions(id,register_name,user_id,opening,opened_at,closed_at,expected,counted,difference) VALUES('s','Desk','operator',100,'2020-01-01','2020-01-01',300,100,-200)",
      )
      .run();
    const next = await beginBackup(store.env);
    await expect(createBackup(store.env, next)).rejects.toMatchObject({
      code: "BACKUP_INTEGRITY",
    });
    expect(
      await db
        .prepare("SELECT id FROM backup_runs WHERE status='COMPLETED'")
        .first(),
    ).toEqual({ id: good.id });
    expect(
      await db
        .prepare("SELECT status,error_code FROM backup_runs WHERE id=?")
        .bind(next)
        .first(),
    ).toEqual({ status: "FAILED", error_code: "BACKUP_INTEGRITY" });
  } finally {
    await store.close();
  }
});
