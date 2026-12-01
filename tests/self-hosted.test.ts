import { transfer } from "./helpers/transfer";
import {
  copyFile,
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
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
import { seal } from "../src/server/core/crypto";
import { digest, schema } from "../src/server/modules/operations/integrity";


it("restores a large pre-migration store and encrypted receipts from portable files, then survives a restart", async () => {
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
  const receipt = await readFile("public/icon-192.png");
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
    await source.env.DB.prepare(`
      WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<50001)
      INSERT INTO customers SELECT printf('c%d',n), printf('%0160d',n),'70000000','2020' FROM seq
    `).run();
    await source.env.DB.prepare(`INSERT INTO expenses
      SELECT 'exp','Test','Travel',50,'CASH',0,'2020',id,'2020' FROM users`).run();
    await source.env.DB.prepare(`INSERT INTO attachments
      SELECT 'receipt','exp','attachments/test.png','test.png',id,'2020' FROM users`).run();
    await source.env.BUCKET.put("attachments/test.png", receipt);
    await source.env.DB.prepare(
      "INSERT INTO orders(id,code,channel,status,delivery_type,total,created_at) VALUES('old','QA-LEGACY','ONLINE','PENDING_CONFIRMATION','PICKUP',0,?)",
    )
      .bind(new Date().toISOString())
      .run();
    await source.env.DB.batch([
      source.env.DB.prepare("INSERT INTO cash_sessions(id,register_name,user_id,opening,opened_at) SELECT 'shift','Caja 1',id,0,'2020' FROM users"),
      source.env.DB.prepare("INSERT INTO orders(id,code,channel,status,delivery_type,total,actor_id,created_at) SELECT 'old-pos','QA-REGISTER','POS','FULFILLED','PICKUP',800,id,'2020' FROM users"),
      source.env.DB.prepare("INSERT INTO payments SELECT 'old-payment','old-pos','BANK_QR',800,NULL,id,'2020' FROM users"),
    ]);
    await transfer({
      source: { url: server.url, operations_secret: secrets.OPERATIONS_SECRET },
      directory,
    });
    await server.close();
    server = undefined;
    const manifest = JSON.parse(
      await readFile(join(directory, "manifest.json"), "utf8"),
    );
    expect(manifest.media.some((file: { key: string }) => file.key.startsWith("parts/customers-"))).toBe(true);
    const savedReceipt = await readFile(join(directory, "media", "attachments", "test.png"));
    expect(savedReceipt).not.toEqual(receipt);
    expect(savedReceipt.includes(receipt)).toBe(false);
    const target = await openStore({ dataDir, secrets: targetSecrets });
    server = await listenStore(target, { port: 0 });
    const restoreConfig = {
      target: {
        url: server.url,
        operations_secret: targetSecrets.OPERATIONS_SECRET,
      },
      directory,
    };
    const receiptPath = join(directory, "media", "attachments", "test.png");
    const damaged = Buffer.from(savedReceipt);
    damaged[0] ^= 1;
    await writeFile(receiptPath, damaged);
    await expect(transfer(restoreConfig)).rejects.toThrow("Incorrect media size or checksum");
    expect(await target.env.DB.prepare("SELECT COUNT(*) AS n FROM restore_state").first()).toEqual({ n: 0 });
    await writeFile(receiptPath, savedReceipt);
    const restored = await transfer(restoreConfig);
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
        "SELECT code,delivery_zone_name FROM orders WHERE id='old'",
      ).first(),
    ).toEqual({ code: "QA-LEGACY", delivery_zone_name: null });
    expect(
      new Uint8Array(
        await (await reopened.env.BUCKET.get("brand.png"))!.arrayBuffer(),
      ),
    ).toEqual(logo);
    expect(await reopened.env.DB.prepare("SELECT session_id,branch_id FROM orders WHERE id='old-pos'").first()).toEqual({session_id:"shift",branch_id:"principal"});
    expect(Buffer.from(await (await reopened.env.BUCKET.get("attachments/test.png"))!.arrayBuffer())).toEqual(receipt);
    expect(await reopened.env.DB.prepare("SELECT COUNT(*) AS n FROM customers").first()).toEqual({ n: 50001 });
    expect((await post(server.url, "/auth/login", login)).status).toBe(200);
  } finally {
    await server?.close();
    await rm(root, { recursive: true, force: true });
  }
}, 90000);

it("restores v1 archives containing inline rows and unencrypted receipt files", async () => {
  const root = await mkdtemp(join(tmpdir(), "microstore-v1-"));
  const secrets = { BACKUP_SECRET: crypto.randomUUID(), OPERATIONS_SECRET: crypto.randomUUID() };
  const store = await testStore(secrets);
  const server = await listenStore(store, { port: 0 });
  try {
    const key = "attachments/legacy.png";
    const receipt = Uint8Array.from([137, 80, 78, 71]);
    const file = { key, size: receipt.length, checksum: await digest(receipt.buffer) };
    const snapshot = await seal(JSON.stringify({
      version: "1.0.0", source_installation: "legacy", schema: await schema(store.env.DB),
      tables: { customers: [{ id: "c", name: "Legacy", phone: "70000000", created_at: "2020" }] },
      media: [{ ...file, backup_key: "backups/media/" + file.checksum }],
    }), secrets.BACKUP_SECRET, "microstore-backup-v1");
    await mkdir(join(root, "media", "attachments"), { recursive: true });
    await writeFile(join(root, "media", key), receipt);
    await writeFile(join(root, "snapshot.enc"), snapshot);
    await writeFile(join(root, "manifest.json"), JSON.stringify({ source_installation: "legacy", media: [file] }));
    const result = await transfer({
      target: { url: server.url, operations_secret: secrets.OPERATIONS_SECRET }, directory: root,
    });
    expect(result.restoration.ok).toBe(true);
    expect(await store.env.DB.prepare("SELECT name FROM customers").first()).toEqual({ name: "Legacy" });
    expect(new Uint8Array(await (await store.env.BUCKET.get(key))!.arrayBuffer())).toEqual(receipt);
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});

it.skipIf(!process.getuid)("refuses a shared POSIX directory and restricts SQLite files in a private one", async () => {
  const root = await mkdtemp(join(tmpdir(), "microstore-modes-"));
  try {
    await chmod(root, 0o755);
    await expect(openStore({ dataDir: root })).rejects.toThrow("DATA_DIR");
    await chmod(root, 0o700);
    const filename = join(root, "store.sqlite");
    await writeFile(filename, "");
    await chmod(filename, 0o644);
    const store = await openStore({ dataDir: root });
    try {
      for (const suffix of ["", "-wal", "-shm"])
        expect((await stat(filename + suffix)).mode & 0o077).toBe(0);
    } finally {
      await store.close();
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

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

it("keeps a consistent backup view while the store accepts writes", async () => {
  const store = await testStore();
  try {
    const db = store.env.DB;
    const count = "SELECT COUNT(*) AS n FROM customers";
    await db.withReadSnapshot(async (snapshot) => {
      expect(await snapshot.prepare(count).first()).toEqual({ n: 0 });
      await db.prepare("INSERT INTO customers VALUES('new','Customer','70000000','2020')").run();
      expect(await snapshot.prepare(count).first()).toEqual({ n: 0 });
    });
    expect(await db.prepare(count).first()).toEqual({ n: 1 });
  } finally {
    await store.close();
  }
});
