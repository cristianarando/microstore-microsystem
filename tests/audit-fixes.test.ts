import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { hash } from "../src/server/core/db";
import { publishStoreEvent } from "../src/server/core/events";
import { encode } from "fast-png";
import { passwordHash } from "../src/server/modules/auth";
import { beginBackup, createBackup, integrity, pruneBackups } from "../src/server/modules/operations";
import type { Database } from "../src/runtime/contracts";
import { testStore, type TestStore } from "./helpers/store";

let store: TestStore;
let db: Database;
let ownerCookie = "";
const origin = "http://localhost";

async function req(
  path: string,
  body?: unknown,
  options: {
    method?: string;
    cookie?: string;
    ip?: string;
    raw?: Uint8Array;
  } = {},
) {
  const response = await store.fetch(
    new Request(origin + path, {
      method:
        options.method ?? (body === undefined && !options.raw ? "GET" : "POST"),
      headers: {
        Origin: origin,
        Cookie: options.cookie ?? ownerCookie,
        "Content-Type": options.raw ? "image/png" : "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      ...(options.raw
        ? { body: Uint8Array.from(options.raw) }
        : body !== undefined
          ? { body: JSON.stringify(body) }
          : {}),
    }),
    options.ip ?? "127.0.0.1",
  );
  let data: any;
  try {
    data = await response.clone().json();
  } catch {
    data = await response.clone().text();
  }
  return { status: response.status, data, response };
}

async function createProduct(
  name = "Audit test product",
  variants = [
    {
      sku: "AUD-" + crypto.randomUUID().slice(0, 8),
      attributes: "Única",
      price: 2500,
      cost: 1000,
      minimum: 1,
      initial_stock: 5,
    },
  ],
  categoryId: string | null = null,
) {
  const res = await req("/api/v1/admin/products", {
    name,
    description: "Safe $' $` $& description",
    category_id: categoryId,
    published: true,
    variants,
  });
  expect(res.status, JSON.stringify(res.data)).toBe(201);
  return res.data.id as string;
}

beforeAll(async () => {
  store = await testStore({
    AUTH_SECRET: "test-auth-secret-with-at-least-32-characters",
    BACKUP_SECRET: "test-backup-secret-with-more-than-32-characters",
    TRACKING_SECRET: "test-tracking-secret-at-least-32-characters",
    INSTALLATION_ID: "audit-fixes-suite",
  });
  db = store.env.DB;
  await db
    .prepare("INSERT INTO users VALUES('owner','Owner','owner@audit.test',?,'OWNER',1,?)")
    .bind(await passwordHash("Audit-owner-password-2026"), new Date().toISOString())
    .run();
  await db
    .prepare("INSERT INTO store_config(id,name,whatsapp) VALUES(1,'Audit Store','59170000000')")
    .run();
  const login = await req("/api/v1/auth/login", {
    email: "owner@audit.test",
    password: "Audit-owner-password-2026",
  });
  expect(login.status).toBe(200);
  ownerCookie = login.response.headers.get("set-cookie")!.split(";")[0];
}, 60000);

afterAll(async () => {
  await store?.close();
});

describe("Audit fixes verification", () => {
  it.each(["logout", "expiry", "demotion", "deactivation"])(
    "ends an open order feed after %s before delivering the next event",
    async (change) => {
      const userId = crypto.randomUUID();
      const token = crypto.randomUUID();
      const sessionHash = await hash(token);
      await db.prepare("INSERT INTO users VALUES(?,?,?,'unused','SELLER',1,?)")
        .bind(userId, "Seller", userId + "@example.test", new Date().toISOString()).run();
      await db.prepare("INSERT INTO sessions VALUES(?,?,?)")
        .bind(sessionHash, userId, new Date(Date.now() + 60_000).toISOString()).run();
      const cookie = "microstore_session=" + token;
      const stream = await store.fetch(new Request(origin + "/api/v1/admin/orders/events", {
        headers: { Cookie: cookie },
      }));
      expect(stream.status).toBe(200);
      const reader = stream.body!.getReader();
      try {
        expect(new TextDecoder().decode((await reader.read()).value)).toContain(": connected");
        if (change === "logout") await req("/api/v1/auth/logout", {}, { cookie });
        if (change === "expiry") await db.prepare("UPDATE sessions SET expires_at='2000' WHERE token_hash=?").bind(sessionHash).run();
        if (change === "demotion") await db.prepare("UPDATE users SET role='INVENTORY' WHERE id=?").bind(userId).run();
        if (change === "deactivation") await db.prepare("UPDATE users SET active=0 WHERE id=?").bind(userId).run();
        publishStoreEvent(db, { type: "order.updated", orderId: "fixture", status: "READY" });
        expect((await reader.read()).done).toBe(true);
      } finally {
        await reader.cancel();
      }
    },
  );

  it("normalizes Bolivian phone numbers with invisible Unicode characters and 00591 prefix", async () => {
    const productId = await createProduct("Phone test");
    const variant = (await req("/api/v1/public/product/" + productId)).data[0];
    const order = await req(
      "/api/v1/public/orders",
      {
        items: [{ variant_id: variant.id, quantity: 1, expected_price: variant.price }],
        customer: { name: "Cliente Móvil", phone: "\u202A+591 7123-4567\u202C" },
        delivery_type: "PICKUP",
      },
      { cookie: "" },
    );
    expect(order.status, JSON.stringify(order.data)).toBe(201);
    const saved = await req("/api/v1/admin/orders/" + order.data.id);
    expect(saved.data.customer_phone).toBe("59171234567");

    const orderZero = await req(
      "/api/v1/public/orders",
      {
        items: [{ variant_id: variant.id, quantity: 1, expected_price: variant.price }],
        customer: { name: "Cliente Prefijo", phone: "00591 7654 3210" },
        delivery_type: "PICKUP",
      },
      { cookie: "" },
    );
    expect(orderZero.status).toBe(201);
    const savedZero = await req("/api/v1/admin/orders/" + orderZero.data.id);
    expect(savedZero.data.customer_phone).toBe("59176543210");
  });

  it("rejects /public/quote when store WhatsApp is unconfigured", async () => {
    const productId = await createProduct("Quote check");
    const variant = (await req("/api/v1/public/product/" + productId)).data[0];
    await db.prepare("UPDATE store_config SET whatsapp='' WHERE id=1").run();
    try {
      const quote = await req(
        "/api/v1/public/quote",
        {
          items: [{ variant_id: variant.id, quantity: 1, expected_price: variant.price }],
          delivery_type: "PICKUP",
        },
        { cookie: "" },
      );
      expect(quote.status).toBe(409);
      expect(quote.data.code).toBe("STORE_NOT_READY");
    } finally {
      await db.prepare("UPDATE store_config SET whatsapp='59170000000' WHERE id=1").run();
    }
  });

  it("handles dots in product slugs, malformed %, deactivated variants, and $ sequences in SSR", async () => {
    const productId = await createProduct("Cable USB 3.0 $' $` $&");
    const slugWithDot = await req("/producto/cable-usb-3.0--" + productId, undefined, { cookie: "" });
    expect(slugWithDot.status).toBe(200);
    expect(slugWithDot.data).toContain('<meta name="description" content="Safe $&#39; $` $&amp; description"/>');

    const badPercent = await req("/producto/%E0%A4%A", undefined, { cookie: "" });
    expect(badPercent.status).toBe(400);

    const variant = (await req("/api/v1/public/product/" + productId)).data[0];
    await req("/api/v1/admin/variants/" + variant.id + "/status", { active: false, version: 1 });
    const inactivePage = await req("/producto/" + productId, undefined, { cookie: "" });
    expect(inactivePage.status).toBe(404);
    expect(inactivePage.response.headers.get("content-security-policy")).toBeTruthy();
    expect((await req("/sitemap.xml", undefined, { cookie: "" })).data).not.toContain(productId);
  });

  it("prevents cross-IP login lockout DoS and enforces exact logout cookie boundaries", async () => {
    for (let i = 0; i < 9; i++) {
      await req(
        "/api/v1/auth/login",
        { email: "owner@audit.test", password: "wrong-password" },
        { cookie: "", ip: "198.51.100.99" },
      );
    }
    const attackerBlocked = await req(
      "/api/v1/auth/login",
      { email: "owner@audit.test", password: "wrong-password" },
      { cookie: "", ip: "198.51.100.99" },
    );
    expect(attackerBlocked.status).toBe(429);

    const legitLogin = await req(
      "/api/v1/auth/login",
      { email: "owner@audit.test", password: "Audit-owner-password-2026" },
      { cookie: "", ip: "203.0.113.10" },
    );
    expect(legitLogin.status).toBe(200);
    const legitCookie = legitLogin.response.headers.get("set-cookie")!.split(";")[0];

    await req(
      "/api/v1/auth/logout",
      {},
      { cookie: "fake_microstore_session=attacker; " + legitCookie },
    );
    expect((await req("/api/v1/auth/me", undefined, { cookie: legitCookie })).status).toBe(401);
  });

  it("blocks cash outflows that would make expected drawer balance negative", async () => {
    const open = await req("/api/v1/admin/cash/sessions", {
      register_name: "Guard register",
      opening: 1000,
    });
    expect(open.status).toBe(200);

    const manualTooMuch = await req("/api/v1/admin/cash/movements", {
      session_id: open.data.id,
      amount: -1500,
      reason: "Excess cash withdrawal",
    });
    expect(manualTooMuch.status).toBe(409);
    expect(manualTooMuch.data.code).toBe("INSUFFICIENT_DRAWER_CASH");

    const expenseTooMuch = await req("/api/v1/admin/expenses", {
      description: "Too expensive",
      category: "Servicios",
      amount: 1500,
      method: "CASH",
      paid: true,
      incurred_on: "2026-11-28",
    });
    expect(expenseTooMuch.status).toBe(409);
    expect(expenseTooMuch.data.code).toBe("INSUFFICIENT_DRAWER_CASH");

    const close = await req("/api/v1/admin/cash/sessions/" + open.data.id + "/close", {
      counted: 1000,
      reason: "Closing clean",
      expected_balance: 1000,
    });
    expect(close.status).toBe(200);
  });

  it("guards archive against reservations, supports unarchive, SKU swap, category & zone edits, and hides empty categories", async () => {
    const cat = await req("/api/v1/admin/categories", { name: "Categoría Temp" });
    expect(cat.status).toBe(200);
    const catId = cat.data.id as string;
    expect((await req("/api/v1/public/categories", undefined, { cookie: "" })).data.some((c: any) => c.id === catId)).toBe(false);

    const productId = await createProduct(
      "Swap & Archive",
      [
        { sku: "SWAP-A", attributes: "Talla: S", price: 1000, cost: 500, minimum: 1, initial_stock: 3 },
        { sku: "SWAP-B", attributes: "Talla: M", price: 1200, cost: 600, minimum: 1, initial_stock: 3 },
      ],
      catId,
    );
    expect((await req("/api/v1/public/categories", undefined, { cookie: "" })).data.some((c: any) => c.id === catId)).toBe(true);

    const rows = (await req("/api/v1/admin/products")).data.filter((v: any) => v.product_id === productId);
    const swap = await req(
      "/api/v1/admin/products/" + productId,
      {
        name: "Swap & Archive",
        description: "",
        published: true,
        category_id: catId,
        version: rows[0].product_version,
        variants: [
          { id: rows[0].id, sku: "SWAP-B", attributes: rows[0].attributes, price: 1000, minimum: 1, version: rows[0].version },
          { id: rows[1].id, sku: "SWAP-A", attributes: rows[1].attributes, price: 1200, minimum: 1, version: rows[1].version },
        ],
      },
      { method: "PATCH" },
    );
    expect(swap.status, JSON.stringify(swap.data)).toBe(200);

    const order = await req(
      "/api/v1/public/orders",
      {
        items: [{ variant_id: rows[0].id, quantity: 1, expected_price: 1000 }],
        customer: { name: "Reserva", phone: "71112233" },
        delivery_type: "PICKUP",
      },
      { cookie: "" },
    );
    expect(order.status).toBe(201);
    expect((await req("/api/v1/admin/orders/" + order.data.id + "/transition", { status: "CONFIRMED", version: 1 })).status).toBe(200);
    expect((await req("/api/v1/admin/products/" + productId + "/archive", {})).status).toBe(409);

    expect((await req("/api/v1/admin/orders/" + order.data.id + "/transition", { status: "CANCELLED", version: 2, reason: "Release" })).status).toBe(200);
    expect((await req("/api/v1/admin/products/" + productId + "/archive", {})).status).toBe(200);

    expect((await req("/api/v1/admin/categories/" + catId, { name: "Categoría Renombrada" }, { method: "PATCH" })).status).toBe(200);
    expect((await req("/api/v1/admin/categories/" + catId, undefined, { method: "DELETE" })).status).toBe(200);

    expect((await req("/api/v1/admin/products/" + productId + "/unarchive", {})).status).toBe(200);
    const restored = (await req("/api/v1/admin/products")).data.find((v: any) => v.product_id === productId);
    expect(restored.published).toBe(0);

    const zone = await req("/api/v1/admin/delivery-zones", { name: "Zona Norte", fee: 1000 });
    expect(zone.status).toBe(200);
    expect((await req("/api/v1/admin/delivery-zones/" + zone.data.id, { name: "Zona Sur", fee: 1500 }, { method: "PATCH" })).status).toBe(200);
  });

  it("deduplicates backup media, prunes old backups, deletes orphan images, and accepts reordered query cursors", async () => {
    const png1 = encode({ width: 2, height: 2, channels: 4, depth: 8, data: new Uint8Array(16).fill(111) });
    const png2 = encode({ width: 2, height: 2, channels: 4, depth: 8, data: new Uint8Array(16).fill(222) });
    const firstLogo = await req("/api/v1/admin/config/images/logo", undefined, { raw: png1 });
    expect(firstLogo.status).toBe(200);
    const secondLogo = await req("/api/v1/admin/config/images/logo", undefined, { raw: png2 });
    expect(secondLogo.status).toBe(200);
    expect(await store.env.BUCKET.head(firstLogo.data.key)).toBeNull();

    await db.prepare("INSERT INTO expenses(id,category,description,amount,method,paid,incurred_on,actor_id,created_at) VALUES('backup-expense','Test','Receipt',10,'CASH',0,'2026','owner','2026')").run();
    const receipt = await req("/api/v1/admin/expenses/backup-expense/attachments", undefined, { raw: png1 });
    expect(receipt.status).toBe(200);
    const b1 = await createBackup(store.env, await beginBackup(store.env));
    const b2 = await createBackup(store.env, await beginBackup(store.env));
    const b3 = await createBackup(store.env, await beginBackup(store.env));
    const m1 = (await req("/api/v1/admin/backups/" + b1.id + "/manifest")).data.media[0];
    expect(m1).toBeTruthy();

    await pruneBackups(store.env, 2);
    const runs = (await req("/api/v1/admin/backups")).data.runs;
    expect(runs.map((r: any) => r.id)).toEqual([b3.id, b2.id]);
    expect(await store.env.BUCKET.head("backups/" + b1.id + "/snapshot.enc")).toBeNull();
    expect(await store.env.BUCKET.head("backups/media/" + m1.checksum)).not.toBeNull();
    const receiptKey = "attachments/" + receipt.data.id + ".png";
    const manifests = await Promise.all([b2, b3].map(async (backup) =>
      (await req("/api/v1/admin/backups/" + backup.id + "/manifest")).data.media
        .find((file: { key: string }) => file.key === receiptKey)));
    expect(manifests[0]?.key).toBe(receiptKey);
    expect(manifests[1]).toEqual(manifests[0]);
    const retained = await req("/api/v1/admin/backups/" + b3.id + "/media?key=" + encodeURIComponent(receiptKey));
    expect(retained.status).toBe(200);

    expect((await req("/api/v1/admin/config/images/logo", undefined, { method: "DELETE" })).status).toBe(200);
    expect(await store.env.BUCKET.head(secondLogo.data.key)).toBeNull();

    const page1 = await req("/api/v1/admin/orders?channel=ONLINE&limit=1");
    const cursor = page1.response.headers.get("X-Next-Cursor");
    if (cursor) {
      const page2 = await req("/api/v1/admin/orders?limit=1&channel=ONLINE&cursor=" + encodeURIComponent(cursor));
      expect(page2.status).toBe(200);
    }
  });

  it("exposes category/zone counts, detaches active products when ?detach=1, and safely deletes delivery zones while preserving order history", async () => {
    const cat = await req("/api/v1/admin/categories", { name: "Para eliminar" });
    expect(cat.status).toBe(200);
    const catId = cat.data.id as string;

    const prodId = await createProduct(
      "Producto con categoría",
      [
        {
          sku: "CAT-DEL-" + crypto.randomUUID().slice(0, 6),
          attributes: "Única",
          price: 1500,
          cost: 800,
          minimum: 1,
          initial_stock: 4,
        },
      ],
      catId,
    );
    const listCats = await req("/api/v1/admin/categories");
    expect(listCats.status).toBe(200);
    expect(listCats.data.find((c: any) => c.id === catId)?.product_count).toBe(1);

    // Without detach=1, deleting an in-use category returns 409 CATEGORY_IN_USE
    const blockedDelete = await req("/api/v1/admin/categories/" + catId, undefined, { method: "DELETE" });
    expect(blockedDelete.status).toBe(409);
    expect(blockedDelete.data.code).toBe("CATEGORY_IN_USE");

    // With ?detach=1, the category is deleted and active products become uncategorized
    const detachDelete = await req("/api/v1/admin/categories/" + catId + "?detach=1", undefined, { method: "DELETE" });
    expect(detachDelete.status).toBe(200);
    const productAfter = (await req("/api/v1/admin/products")).data.find((v: any) => v.product_id === prodId);
    expect(productAfter).toBeTruthy();
    expect(productAfter.category_id).toBeNull();

    // Delivery zone deletion after receiving an order preserves snapshots and satisfies FK integrity
    const zone = await req("/api/v1/admin/delivery-zones", { name: "Zona Temporal", fee: 1800 });
    expect(zone.status).toBe(200);
    const zoneId = zone.data.id as string;

    const variant = (await req("/api/v1/admin/products")).data.find((v: any) => v.product_id === prodId);
    const deliveryOrder = await req(
      "/api/v1/public/orders",
      {
        items: [{ variant_id: variant.id, quantity: 1, expected_price: variant.price }],
        customer: { name: "Cliente Zona", phone: "71234567" },
        delivery_type: "DELIVERY",
        zone_id: zoneId,
        address: "Av. Arce 123, La Paz",
      },
      { cookie: "" },
    );
    expect(deliveryOrder.status).toBe(201);

    const adminZones = await req("/api/v1/admin/delivery-zones");
    expect(adminZones.data.find((z: any) => z.id === zoneId)?.order_count).toBe(1);

    const deleteZone = await req("/api/v1/admin/delivery-zones/" + zoneId, undefined, { method: "DELETE" });
    expect(deleteZone.status).toBe(200);

    const publicZones = await req("/api/v1/public/delivery-zones", undefined, { cookie: "" });
    expect(publicZones.data.some((z: any) => z.id === zoneId)).toBe(false);

    const orderRow = await db.prepare("SELECT delivery_zone_id, delivery_zone_name, delivery_fee FROM orders WHERE id=?").bind(deliveryOrder.data.id).first();
    expect(orderRow).toEqual({
      delivery_zone_id: null,
      delivery_zone_name: "Zona Temporal",
      delivery_fee: 1800,
    });

    expect((await integrity(db)).ok).toBe(true);
  });

  it("exposes tracking items/subtotal/zone/WhatsApp, Spanish audit search, duplicate email guard, conditional cash close reason, and payment/refund details", async () => {
    const prodId = await createProduct("Camisa Andina", [
      {
        sku: "CAM-01-" + crypto.randomUUID().slice(0, 6),
        attributes: "Talla: L",
        price: 5500,
        cost: 2500,
        minimum: 1,
        initial_stock: 10,
      },
    ]);
    const zone = await req("/api/v1/admin/delivery-zones", {
      name: "Zona Centro Audit",
      fee: 1500,
    });
    expect(zone.status).toBe(200);
    const variant = (await req("/api/v1/admin/products")).data.find(
      (v: any) => v.product_id === prodId,
    );

    const pub = await req(
      "/api/v1/public/orders",
      {
        items: [{ variant_id: variant.id, quantity: 2, expected_price: 5500 }],
        customer: { name: "Luis QA", phone: "76543210" },
        delivery_type: "DELIVERY",
        zone_id: zone.data.id,
        address: "Calle Murillo 456, La Paz",
      },
      { cookie: "" },
    );
    expect(pub.status).toBe(201);
    const token = (pub.data.tracking_url as string).split("/pedido/")[1];
    const track = await req("/api/v1/public/track/" + token, undefined, { cookie: "" });
    expect(track.status).toBe(200);
    expect(track.data.subtotal).toBe(11000);
    expect(track.data.delivery_fee).toBe(1500);
    expect(track.data.delivery_zone_name).toBe("Zona Centro Audit");
    expect(track.data.whatsapp_url).toContain("wa.me/");
    expect(track.data.items).toHaveLength(1);
    expect(track.data.items[0].name).toBe("Camisa Andina");

    // Spanish audit label filtering (accent-insensitive)
    const auditSearch = await req("/api/v1/admin/audit?q=Zona%20de%20delivery");
    expect(auditSearch.status).toBe(200);
    expect(auditSearch.data.some((a: any) => a.action === "delivery-zone")).toBe(true);

    // Duplicate team email check
    const email = "dup-" + crypto.randomUUID().slice(0, 6) + "@audit.test";
    const team1 = await req("/api/v1/admin/team", {
      name: "Vendedor Uno",
      email,
      password: "Valid-password-1234",
      role: "SELLER",
    });
    expect(team1.status).toBe(200);
    const team2 = await req("/api/v1/admin/team", {
      name: "Vendedor Dos",
      email: email.toUpperCase(),
      password: "Valid-password-1234",
      role: "SELLER",
    });
    expect(team2.status).toBe(409);
    expect(team2.data.code).toBe("EMAIL_IN_USE");

    // Cash close allows empty reason on match and requires >=3 chars on discrepancy
    const cashOpen = await req("/api/v1/admin/cash/sessions", {
      register_name: "Caja QA",
      opening: 2000,
    });
    expect(cashOpen.status).toBe(200);
    const mismatchNoReason = await req(
      "/api/v1/admin/cash/sessions/" + cashOpen.data.id + "/close",
      { counted: 1900, reason: "", expected_balance: 2000 },
    );
    expect(mismatchNoReason.status).toBe(422);
    expect(mismatchNoReason.data.code).toBe("REASON_REQUIRED");

    // A second movement commits after validation, before the close transaction.
    const batch = db.batch.bind(db);
    const interveningMovement = vi.spyOn(db, "batch").mockImplementationOnce(async (statements) => {
      await db.prepare("INSERT INTO cash_movements VALUES(?,?,100,'MANUAL_IN',?,'Test movement','owner',?)")
        .bind(crypto.randomUUID(), cashOpen.data.id, crypto.randomUUID(), new Date().toISOString()).run();
      return batch(statements);
    });
    try {
      const stale = await req("/api/v1/admin/cash/sessions/" + cashOpen.data.id + "/close", { counted: 2000 });
      expect(stale.status).toBe(409);
      expect(await db.prepare("SELECT closed_at FROM cash_sessions WHERE id=?").bind(cashOpen.data.id).first())
        .toEqual({ closed_at: null });
    } finally {
      interveningMovement.mockRestore();
    }
    const exactNoReason = await req(
      "/api/v1/admin/cash/sessions/" + cashOpen.data.id + "/close",
      { counted: 2100, reason: "" },
    );
    expect(exactNoReason.status).toBe(200);

    // Order payment reference + cancellation refund reference & note
    await req("/api/v1/admin/orders/" + pub.data.id + "/transition", {
      status: "CONFIRMED",
      version: 1,
    });
    await req("/api/v1/admin/orders/" + pub.data.id + "/payments", {
      method: "BANK_TRANSFER",
      reference: "TRX-QA-99",
      verified: true,
    });
    await req("/api/v1/admin/orders/" + pub.data.id + "/transition", {
      status: "CANCELLED",
      version: 2,
      reason: "Cliente desistió",
    });
    await req("/api/v1/admin/orders/" + pub.data.id + "/refund", {
      method: "BANK_TRANSFER",
      verified: true,
      reference: "REF-QA-77",
      note: "Devolución comprobada",
    });
    const detail = await req("/api/v1/admin/orders/" + pub.data.id);
    expect(detail.status).toBe(200);
    expect(detail.data.payment.reference).toBe("TRX-QA-99");
    expect(detail.data.cancellation_refund.reference).toBe("REF-QA-77");
    expect(detail.data.cancellation_refund.note).toBe("Devolución comprobada");
  });

  it("supports team editing, supplier/customer lifecycle guards, zero-history deletion, and audit date/actor filters", async () => {
    // 1. Unused employee can be edited and permanently deleted
    const tempEmail = "temp-" + crypto.randomUUID().slice(0, 6) + "@audit.test";
    const createdTemp = await req("/api/v1/admin/team", {
      name: "Temporal QA",
      email: tempEmail,
      password: "Valid-password-1234",
      role: "SELLER",
    });
    expect(createdTemp.status).toBe(200);
    const tempId = createdTemp.data.id as string;

    const updatedEmail = "edited-" + crypto.randomUUID().slice(0, 6) + "@audit.test";
    const editedTemp = await req(
      "/api/v1/admin/team/" + tempId,
      { name: "Temporal Editado", email: updatedEmail, role: "INVENTORY" },
      { method: "PATCH" },
    );
    expect(editedTemp.status).toBe(200);

    const teamListBefore = (await req("/api/v1/admin/team")).data;
    const tempRow = teamListBefore.find((u: any) => u.id === tempId);
    expect(tempRow.name).toBe("Temporal Editado");
    expect(tempRow.role).toBe("INVENTORY");
    expect(tempRow.has_history).toBe(0);

    const deletedTemp = await req("/api/v1/admin/team/" + tempId, undefined, {
      method: "DELETE",
    });
    expect(deletedTemp.status, JSON.stringify(deletedTemp.data)).toBe(200);

    // 2. Employee with login/audit history cannot be hard-deleted, must be deactivated
    const activeEmail = "active-" + crypto.randomUUID().slice(0, 6) + "@audit.test";
    const createdActive = await req("/api/v1/admin/team", {
      name: "Empleado Historial",
      email: activeEmail,
      password: "Valid-password-1234",
      role: "SELLER",
    });
    expect(createdActive.status).toBe(200);
    const activeId = createdActive.data.id as string;

    const loginActive = await req(
      "/api/v1/auth/login",
      { email: activeEmail, password: "Valid-password-1234" },
      { cookie: "" },
    );
    expect(loginActive.status).toBe(200);

    const deleteWithHistory = await req("/api/v1/admin/team/" + activeId, undefined, {
      method: "DELETE",
    });
    expect(deleteWithHistory.status).toBe(409);
    expect(deleteWithHistory.data.code).toBe("USER_HAS_HISTORY");

    // 3. Audit filters: actor_id (staff & public) and valid/invalid Bolivia date ranges
    const byActor = await req("/api/v1/admin/audit?actor_id=" + activeId);
    expect(byActor.status).toBe(200);
    expect(byActor.data.length).toBeGreaterThan(0);
    expect(byActor.data.every((a: any) => a.actor_id === activeId)).toBe(true);

    const byPublic = await req("/api/v1/admin/audit?actor_id=public");
    expect(byPublic.status).toBe(200);
    expect(byPublic.data.length).toBeGreaterThan(0);
    expect(byPublic.data.every((a: any) => a.actor_id === null)).toBe(true);

    const boliviaToday = new Date(Date.now() - 4 * 3600_000).toISOString().slice(0, 10);
    const byDate = await req(`/api/v1/admin/audit?start=${boliviaToday}&end=${boliviaToday}`);
    expect(byDate.status).toBe(200);
    expect(byDate.data.length).toBeGreaterThan(0);

    const invalidDateRange = await req("/api/v1/admin/audit?start=2026-12-10&end=2026-12-01");
    expect(invalidDateRange.status).toBe(422);
    expect(invalidDateRange.data.code).toBe("DATE_RANGE");

    // 4. Supplier status toggle, purchase guard on inactive supplier, and zero-purchase deletion
    const prodId = await createProduct("Producto Proveedor", [
      {
        sku: "SUP-QA-" + crypto.randomUUID().slice(0, 6),
        attributes: "Única",
        price: 3000,
        cost: 1500,
        minimum: 1,
        initial_stock: 2,
      },
    ]);
    const variant = (await req("/api/v1/admin/products")).data.find(
      (v: any) => v.product_id === prodId,
    );

    const supUsed = await req("/api/v1/admin/suppliers", {
      name: "Proveedor Con Compra",
      phone: "70001122",
      notes: "Activo",
    });
    expect(supUsed.status).toBe(200);
    const supUsedId = supUsed.data.id as string;

    expect(
      (
        await req("/api/v1/admin/suppliers/" + supUsedId + "/status", {
          active: false,
        })
      ).status,
    ).toBe(200);

    const blockedPurchase = await req("/api/v1/admin/purchases", {
      supplier_id: supUsedId,
      items: [{ variant_id: variant.id, quantity: 3, cost: 1400 }],
    });
    expect(blockedPurchase.status).toBe(409);
    expect(blockedPurchase.data.code).toBe("SUPPLIER_INACTIVE");

    expect(
      (
        await req("/api/v1/admin/suppliers/" + supUsedId + "/status", {
          active: true,
        })
      ).status,
    ).toBe(200);
    const createdPurchase = await req("/api/v1/admin/purchases", {
      supplier_id: supUsedId,
      items: [{ variant_id: variant.id, quantity: 3, cost: 1400 }],
    });
    expect(createdPurchase.status).toBe(200);

    const deleteUsedSupplier = await req(
      "/api/v1/admin/suppliers/" + supUsedId,
      undefined,
      { method: "DELETE" },
    );
    expect(deleteUsedSupplier.status).toBe(409);
    expect(deleteUsedSupplier.data.code).toBe("SUPPLIER_HAS_PURCHASES");

    const supUnused = await req("/api/v1/admin/suppliers", {
      name: "Proveedor Sin Compra",
      phone: "",
      notes: "",
    });
    expect(
      (
        await req("/api/v1/admin/suppliers/" + supUnused.data.id, undefined, {
          method: "DELETE",
        })
      ).status,
    ).toBe(200);

    // 5. Customer editing & zero-order deletion guard
    const customers = (await req("/api/v1/admin/customers")).data;
    const withOrders = customers.find((c: any) => Number(c.order_count) > 0);
    expect(withOrders).toBeTruthy();
    const editCustomer = await req(
      "/api/v1/admin/customers/" + withOrders.id,
      { name: "Luis QA Actualizado", phone: "76543219" },
      { method: "PATCH" },
    );
    expect(editCustomer.status).toBe(200);
    const deleteWithOrders = await req(
      "/api/v1/admin/customers/" + withOrders.id,
      undefined,
      { method: "DELETE" },
    );
    expect(deleteWithOrders.status).toBe(409);
    expect(deleteWithOrders.data.code).toBe("CUSTOMER_HAS_ORDERS");

    const unusedCustomerId = crypto.randomUUID();
    await db
      .prepare("INSERT INTO customers VALUES(?,?,?,?)")
      .bind(unusedCustomerId, "Cliente Sin Pedidos", "+59171234567", new Date().toISOString())
      .run();
    const deleteUnusedCustomer = await req(
      "/api/v1/admin/customers/" + unusedCustomerId,
      undefined,
      { method: "DELETE" },
    );
    expect(deleteUnusedCustomer.status).toBe(200);
  });

  it("streams real-time SSE order events to authorized sales staff without duplicating replays", async () => {
    // 1. Inventory-only staff cannot open the order SSE stream
    const invEmail = "inv-sse-" + crypto.randomUUID().slice(0, 6) + "@audit.test";
    const invUser = await req("/api/v1/admin/team", {
      name: "Inventario SSE",
      email: invEmail,
      password: "Valid-password-1234",
      role: "INVENTORY",
    });
    expect(invUser.status).toBe(200);
    const invLogin = await req(
      "/api/v1/auth/login",
      { email: invEmail, password: "Valid-password-1234" },
      { cookie: "" },
    );
    expect(invLogin.status).toBe(200);
    const invCookie = invLogin.response.headers.get("set-cookie")!.split(";")[0];

    const forbiddenSse = await store.fetch(
      new Request(origin + "/api/v1/admin/orders/events", {
        headers: { Origin: origin, Cookie: invCookie },
      }),
      "127.0.0.1",
    );
    expect(forbiddenSse.status).toBe(403);

    // 2. Authorized sales/owner session opens SSE stream
    const prodId = await createProduct("Producto SSE", [
      {
        sku: "SSE-01-" + crypto.randomUUID().slice(0, 6),
        attributes: "Única",
        price: 4200,
        cost: 2000,
        minimum: 1,
        initial_stock: 10,
      },
    ]);
    const variant = (await req("/api/v1/admin/products")).data.find(
      (v: any) => v.product_id === prodId,
    );

    const controller = new AbortController();
    const sseResponse = await store.fetch(
      new Request(origin + "/api/v1/admin/orders/events", {
        headers: { Origin: origin, Cookie: ownerCookie },
        signal: controller.signal,
      }),
      "127.0.0.1",
    );
    expect(sseResponse.status).toBe(200);
    expect(sseResponse.headers.get("content-type")).toContain("text/event-stream");
    expect(sseResponse.headers.get("cache-control")).toContain("no-cache");

    const reader = sseResponse.body!.getReader();
    const decoder = new TextDecoder();
    const buffer = { text: "" };
    const readUntil = async (predicate: (text: string) => boolean) => {
      const deadline = Date.now() + 5000;
      while (!predicate(buffer.text)) {
        if (Date.now() > deadline) {
          throw new Error("Timed out waiting for SSE chunk: " + buffer.text);
        }
        const { value, done } = await Promise.race([
          reader.read(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error("SSE read timeout")), 5000),
          ),
        ]);
        if (done) break;
        buffer.text += decoder.decode(value, { stream: true });
      }
      return buffer.text;
    };

    try {
      await readUntil((t) => t.includes(": connected"));

      // 3. Submit new online order and verify SSE broadcasts order.created
      const idempotencyKey = crypto.randomUUID();
      const orderPayload = {
        items: [{ variant_id: variant.id, quantity: 1, expected_price: 4200 }],
        customer: { name: "Cliente SSE", phone: "77700112" },
        delivery_type: "PICKUP",
      };
      const firstOrder = await store.fetch(
        new Request(origin + "/api/v1/public/orders", {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify(orderPayload),
        }),
        "127.0.0.1",
      );
      expect(firstOrder.status).toBe(201);
      const created = await firstOrder.json();

      await readUntil((t) => t.includes("event: order.created"));
      expect(buffer.text).toContain(created.code);
      expect(buffer.text).toContain("Cliente SSE");

      // 4. Replaying same Idempotency-Key must not emit a duplicate order.created event
      const replayOrder = await store.fetch(
        new Request(origin + "/api/v1/public/orders", {
          method: "POST",
          headers: {
            Origin: origin,
            "Content-Type": "application/json",
            "Idempotency-Key": idempotencyKey,
          },
          body: JSON.stringify(orderPayload),
        }),
        "127.0.0.1",
      );
      expect(replayOrder.status).toBe(200);
      expect((await replayOrder.json()).id).toBe(created.id);

      const transitionRes = await req(
        "/api/v1/admin/orders/" + created.id + "/transition",
        { status: "CONFIRMED", version: 1 },
      );
      expect(transitionRes.status).toBe(200);

      await readUntil((t) => t.includes("event: order.updated"));
      const createdMatches = buffer.text.match(/event: order\.created/g) ?? [];
      expect(createdMatches).toHaveLength(1);
    } finally {
      controller.abort();
      await reader.cancel().catch(() => {});
    }
  });
});
