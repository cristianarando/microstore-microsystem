import { expect, it } from "vitest";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SqliteDatabase } from "../src/runtime/database";
import { one, rows } from "../src/server/core/db";
import { integrity } from "../src/server/modules/operations/integrity";

it("upgrades a confirmed order, live register and immutable ledgers in place", async () => {
  const root = await mkdtemp(join(tmpdir(), "microstore-upgrade-"));
  const db = new SqliteDatabase(join(root, "fixture.sqlite"));
  try {
    for (const name of (await readdir("drizzle")).filter((n) =>
      /^000[0-8]_/.test(n),
    ))
      await copyFile(join("drizzle", name), join(root, name));
    db.migrate(root);
    await db.batch(
      [
        "INSERT INTO store_config(id,name,address,whatsapp,maps_url,hours) VALUES(1,'Comercio','Calle 12','59176543210','https://maps.google.com/?q=La+Paz','9 a 18')",
        "INSERT INTO users VALUES('c','Cajero','test@example.org','fixture','SELLER',1,'2026-01-01')",
        "INSERT INTO products(id,name,created_at) VALUES('p','Botella','2026-01-01')",
        "INSERT INTO variants(id,product_id,sku,price) VALUES('v','p','B-01',2500)",
        "INSERT INTO inventory VALUES('v',8,2,1000)",
        "INSERT INTO inventory_movements VALUES('m','v',8,0,'INITIAL','p','Inicio',1000,'c','2026-01-01')",
        "INSERT INTO inventory_movements VALUES('r','v',0,2,'RESERVE','o','Pedido',NULL,'c','2026-01-02')",
        "INSERT INTO orders(id,code,channel,status,delivery_type,total,tracking_hash,tracking_url,created_at) VALUES('o','MS-1','ONLINE','CONFIRMED','PICKUP',5000,'token-hash','/pedido/original','2026-01-02')",
        "INSERT INTO order_items(id,order_id,variant_id,name,sku,attributes,quantity,unit_price) VALUES('l','o','v','Botella','B-01','Única',2,2500)",
        "INSERT INTO order_history VALUES('h','o','PENDING_CONFIRMATION','CONFIRMED','','c','2026-01-02')",
        "INSERT INTO cash_sessions(id,register_name,user_id,opening,opened_at) VALUES('s','Caja 1','c',1500,'2026-01-01')",
        "INSERT INTO payments VALUES('pay','o','BANK_QR',5000,'ref','c','2026-01-02')",
      ].map((q) => db.prepare(q)),
    );
    const original = await rows(
      db,
      "SELECT * FROM store_migrations ORDER BY name",
    );
    db.migrate("drizzle");
    db.migrate("drizzle");
    expect(
      (await rows(db, "SELECT * FROM store_migrations ORDER BY name")).slice(
        0,
        original.length,
      ),
    ).toEqual(original);
    expect(await one(db, "SELECT * FROM branches")).toMatchObject({
      name: "Principal",
      address: "Calle 12",
      whatsapp: "59176543210",
      hours: "9 a 18",
      maps_url: "https://maps.google.com/?q=La+Paz",
    });
    expect(await one(db, "SELECT * FROM inventory")).toMatchObject({
      on_hand: 8,
      reserved: 2,
      avg_cost: 1000,
      branch_id: "principal",
    });
    expect(await one(db, "SELECT * FROM orders")).toMatchObject({
      id: "o",
      status: "CONFIRMED",
      total: 5000,
      tracking_hash: "token-hash",
      tracking_url: "/pedido/original",
      branch_id: "principal",
    });
    expect(await one(db, "SELECT * FROM cash_sessions")).toMatchObject({
      id: "s",
      closed_at: null,
      opening: 1500,
      branch_id: "principal",
    });
    expect(await one(db, "SELECT * FROM payments")).toMatchObject({
      id: "pay",
      method: "BANK_QR",
      amount: 5000,
      reference: "ref",
    });
    expect(await one(db, "SELECT * FROM order_history")).toMatchObject({
      id: "h",
      actor_id: "c",
    });
    expect(
      await one(db, "SELECT user_id,branch_id FROM staff_branches"),
    ).toEqual({ user_id: "c", branch_id: "principal" });
    await expect(
      db.prepare("UPDATE inventory_movements SET delta=8 WHERE id='m'").run(),
    ).rejects.toThrow("IMMUTABLE");
    expect((await integrity(db)).ok).toBe(true);
  } finally {
    db.close();
    await rm(root, { recursive: true, force: true });
  }
});
