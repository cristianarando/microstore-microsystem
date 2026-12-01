import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { testStore, type TestStore } from "./helpers/store";
import type { Database } from "../src/runtime/contracts";
import { passwordHash } from "../src/server/modules/auth";
import { allocateDiscount } from "../src/server/core/contracts";
let store: TestStore,
  db: Database,
  cookie = "",
  owner = "owner";
const base = "http://localhost";
async function request(
  path: string,
  body?: unknown,
  key = crypto.randomUUID(),
  session = cookie,
  origin = base,
) {
  const response = await store.fetch(new Request(base + "/api/v1" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: origin,
      Cookie: session,
      "Idempotency-Key": key,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  }));
  const data: any = await response.json();
  return { response, status: response.status, data };
}
async function product(stock = 10, price = 1999) {
  const sku = crypto.randomUUID();
  const r = await request("/admin/products", {
    name: "Test product",
    description: "",
    category_id: null,
    published: true,
    variants: [
      {
        sku,
        attributes: "Única",
        price,
        cost: 1000,
        minimum: 3,
        initial_stock: stock,
      },
    ],
  });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  return (await db
    .prepare(
      "SELECT v.*,i.on_hand FROM variants v JOIN inventory i ON i.variant_id=v.id WHERE sku=?",
    )
    .bind(sku)
    .first()) as any;
}
async function open() {
  const r = await request("/admin/cash/sessions", {
    register_name: "Test register",
    opening: 10000,
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.data.id;
}
async function checkout(
  v: any,
  quantity = 1,
  key = crypto.randomUUID(),
  extra = {},
) {
  return request(
    "/pos/checkout",
    {
      items: [{ variant_id: v.id, quantity, expected_price: v.price }],
      method: "CASH",
      received: 1000000,
      verified: false,
      discount: 0,
      ...extra,
    },
    key,
  );
}
async function balance(id: string) {
  return (await db
    .prepare("SELECT * FROM inventory WHERE variant_id=?")
    .bind(id)
    .first()) as any;
}
async function onlineOrder(items: any[]) {
  const r = await request("/public/orders", {
    items: items.map((v) => ({
      variant_id: v.id,
      quantity: v.quantity ?? 1,
      expected_price: v.price,
    })),
    customer: { name: "Ana", phone: "70000000" },
    delivery_type: "PICKUP",
    address: "",
    notes: "",
  });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  return r.data;
}
async function order(id: string) {
  return (await request("/admin/orders/" + id)).data;
}
async function transition(id: string, status: string) {
  const o = await order(id);
  return request("/admin/orders/" + id + "/transition", {
    status,
    version: o.version,
    reason: "Test operation",
  });
}
beforeAll(async () => {
  store = await testStore({
      SETUP_TOKEN: "test-installation-token",
      AUTH_SECRET: "test-auth-secret-with-at-least-32-characters",
      BACKUP_SECRET: "test-backup-secret-with-at-least-32-characters",
      TRACKING_SECRET: "test-tracking-secret-at-least-32-characters",
  });
  db = store.env.DB;
  await db
    .prepare("INSERT INTO users VALUES(?,?,?,?,?,1,?)")
    .bind(
      owner,
      "Test Owner",
      "owner@example.com",
      await passwordHash("Test-password-2026"),
      "OWNER",
      new Date().toISOString(),
    )
    .run();
  await db
    .prepare("INSERT INTO store_config(id,name,whatsapp) VALUES(1,?,?)")
    .bind("Test store", "59170000000")
    .run();
  const login = await request("/auth/login", {
    email: "owner@example.com",
    password: "Test-password-2026",
  });
  expect(login.status, JSON.stringify(login.data)).toBe(200);
  cookie = login.response.headers.get("set-cookie")!.split(";")[0];
  await open();
}, 120000);
afterAll(async () => {
  await store?.close();
});
describe("Inventory, orders, payments and cash on persistent SQLite", () => {
  it("POS-01/02: commits once and returns the same receipt on retry", async () => {
    const v = await product(),
      key = crypto.randomUUID();
    const a = await checkout(v, 2, key),
      b = await checkout(v, 2, key);
    expect(a.status, JSON.stringify(a.data)).toBe(201);
    expect(b.data.id).toBe(a.data.id);
    expect((await balance(v.id)).on_hand).toBe(8);
    const ledger: any = await db
      .prepare(
        "SELECT COUNT(*) AS count FROM inventory_movements WHERE variant_id=? AND type='SALE_OUT'",
      )
      .bind(v.id)
      .first();
    expect(ledger.count).toBe(1);
  });
  it("serializes the last unit across an online reservation and a POS checkout", async () => {
    for (let pass = 0; pass < 8; pass++) {
      const v = await product(1);
      const online = await onlineOrder([v]);
      const path = "/admin/orders/" + online.id + "/transition";
      const current = await order(online.id);
      const reserve = () => request(path, {status:"CONFIRMED", version:current.version});
      const sell = () => checkout(v);
      const [first, second] = await Promise.all(pass % 2 ? [sell(),reserve()] : [reserve(),sell()]);
      const [reservation, sale] = pass % 2 ? [second,first] : [first,second];
      const sold = sale.status === 201;
      expect([reservation.status,sale.status]).toEqual(sold ? [409,201] : [200,409]);
      expect((sold ? reservation : sale).data.code).toBe("INVENTORY_INSUFFICIENT");
      expect(await balance(v.id)).toMatchObject({on_hand:sold ? 0 : 1,reserved:sold ? 0 : 1});
      const ledger = await db.prepare("SELECT type FROM inventory_movements WHERE variant_id=? AND type<>'INITIAL'").bind(v.id).all();
      expect(ledger.results).toEqual([{type:sold ? "SALE_OUT" : "RESERVE"}]);
      const cash = await db.prepare(`SELECT COALESCE(SUM(m.amount),0) AS amount FROM cash_movements m
        JOIN order_items l ON l.order_id=m.source_id WHERE l.variant_id=? AND m.type='SALE'`).bind(v.id).first();
      expect(cash?.amount).toBe(sold ? v.price : 0);
    }
  });
  it("INV-05: exactly one of 20 concurrent sales wins the last unit", async () => {
    const v = await product(1);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => checkout(v)),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(19);
    expect((await balance(v.id)).on_hand).toBe(0);
  });
  it("keeps the inspected price, stock and cash shift attached to the sale", async () => {
    const v = await product(2, 2490);
    const review = await request("/pos/review", [v.id]);
    expect(review.status).toBe(200);
    expect(review.data.offers).toEqual([{ id: v.id, price: 2490, available: 2 }]);
    const stale = await checkout(v, 2, crypto.randomUUID(), { session_id: crypto.randomUUID() });
    expect(stale.status).toBe(409);
    expect(stale.data.code).toBe("CASH_SHIFT_CHANGED");
    expect((await balance(v.id)).on_hand).toBe(2);
    const sale = await checkout(v, 2, crypto.randomUUID(), { session_id: review.data.session_id, received: 5000 });
    expect(sale.status).toBe(201);
    expect((await order(sale.data.id)).cash_received).toBe(5000);
    expect(sale.data.change).toBe(20);
    const adjustment = { variant_id: v.id, delta: 1, reason: "Conteo físico" };
    const staleCount = await request("/admin/inventory/adjustments", { ...adjustment, expected: { on_hand: 2, reserved: 0 } });
    expect(staleCount.status).toBe(409);
    expect((await balance(v.id)).on_hand).toBe(0);
    const counted = await request("/admin/inventory/adjustments", { ...adjustment, expected: { on_hand: 0, reserved: 0 } });
    expect(counted.status).toBe(200);
    expect((await balance(v.id)).on_hand).toBe(1);
  });
  it("ORD-03/04: retries a public request and rejects changed payloads", async () => {
    const v = await product(),
      key = crypto.randomUUID(),
      body = {
        items: [{ variant_id: v.id, quantity: 1, expected_price: v.price }],
        customer: { name: "Ana", phone: "70000000" },
        delivery_type: "PICKUP",
      };
    const a = await request("/public/orders", body, key),
      b = await request("/public/orders", body, key),
      c = await request("/public/orders", { ...body, notes: "Changed" }, key);
    expect(a.data.id).toBe(b.data.id);
    expect(c.status).toBe(409);
    expect((await balance(v.id)).reserved).toBe(0);
    expect(a.data.whatsapp_url).toContain("https://wa.me/59170000000");
    expect(a.status).toBe(201);
    const token = a.data.tracking_url.split("/").pop();
    const saved = await db
      .prepare("SELECT tracking_hash,tracking_url FROM orders WHERE id=?")
      .bind(a.data.id)
      .first();
    expect(saved!.tracking_url).toBeNull();
    expect(JSON.stringify(saved)).not.toContain(token);
    expect((await request("/public/track/" + token)).status).toBe(200);
    const idem = await db
      .prepare("SELECT response FROM idempotency WHERE scope=? AND key=?")
      .bind("public-order", key)
      .first();
    expect(idem!.response).not.toContain(token);
  });
  it("INV-02/03: reserves on confirmation and releases without selling on cancellation", async () => {
    const v = await product(),
      o = await onlineOrder([{ ...v, quantity: 3 }]);
    expect((await transition(o.id, "CONFIRMED")).status).toBe(200);
    expect(await balance(v.id)).toMatchObject({ on_hand: 10, reserved: 3 });
    expect((await transition(o.id, "CANCELLED")).status).toBe(200);
    expect(await balance(v.id)).toMatchObject({ on_hand: 10, reserved: 0 });
  });
  it("ORD-05: rolls back all reservations when one item runs out", async () => {
    const a = await product(1),
      b = await product(1),
      o = await onlineOrder([a, b]);
    expect((await checkout(b)).status).toBe(201);
    expect((await transition(o.id, "CONFIRMED")).status).toBe(409);
    expect((await balance(a.id)).reserved).toBe(0);
    expect((await order(o.id)).status).toBe("PENDING_CONFIRMATION");
  });
  it("ORD-06/PAY-02: payment and delivery consume a reservation once; bank QR adds no cash", async () => {
    const v = await product(),
      o = await onlineOrder([{ ...v, quantity: 3 }]);
    await transition(o.id, "CONFIRMED");
    await transition(o.id, "READY");
    expect((await transition(o.id, "FULFILLED")).status).toBe(409);
    const before: any = await db
      .prepare("SELECT COALESCE(SUM(amount),0) AS amount FROM cash_movements")
      .first();
    const pay = await request("/admin/orders/" + o.id + "/payments", {
      method: "BANK_QR",
      verified: true,
      reference: crypto.randomUUID(),
    });
    expect(pay.status, JSON.stringify(pay.data)).toBe(200);
    expect((await transition(o.id, "FULFILLED")).status).toBe(200);
    expect(await balance(v.id)).toMatchObject({ on_hand: 7, reserved: 0 });
    expect((await transition(o.id, "FULFILLED")).status).toBe(409);
    expect(
      (
        (await db
          .prepare(
            "SELECT COALESCE(SUM(amount),0) AS amount FROM cash_movements",
          )
          .first()) as any
      ).amount,
    ).toBe(before.amount);
  });
  it("INV-06: a negative adjustment cannot consume reserved units", async () => {
    const v = await product(5),
      o = await onlineOrder([{ ...v, quantity: 3 }]);
    await transition(o.id, "CONFIRMED");
    const r = await request("/admin/inventory/adjustments", {
      variant_id: v.id,
      delta: -3,
      reason: "Test adjustment",
    });
    expect(r.status).toBe(409);
    expect(await balance(v.id)).toMatchObject({ on_hand: 5, reserved: 3 });
  });
  it("INV-07/08: partial receipts and retry apply each receipt only once", async () => {
    const v = await product(0);
    const s = await request("/admin/suppliers", {
      name: "Supplier",
      phone: "70000000",
      notes: "",
    });
    const p = await request("/admin/purchases", {
      supplier_id: s.data.id,
      items: [{ variant_id: v.id, quantity: 5, cost: 1200 }],
    });
    expect(p.status, JSON.stringify(p.data)).toBe(200);
    const pi: any = await db
      .prepare("SELECT * FROM purchase_items WHERE purchase_id=?")
      .bind(p.data.id)
      .first();
    const body = { item_id: pi.id, quantity: 2, cost: 1200 },
      key = crypto.randomUUID();
    expect(
      (await request("/admin/purchases/" + p.data.id + "/receive", body, key))
        .status,
    ).toBe(200);
    expect(
      (await request("/admin/purchases/" + p.data.id + "/receive", body, key))
        .status,
    ).toBe(200);
    expect((await balance(v.id)).on_hand).toBe(2);
    expect(
      (
        await request("/admin/purchases/" + p.data.id + "/receive", {
          ...body,
          quantity: 3,
        })
      ).status,
    ).toBe(200);
    expect(await balance(v.id)).toMatchObject({ on_hand: 5, avg_cost: 1200 });
    expect(
      (await request("/admin/purchases/" + p.data.id + "/receive", body))
        .status,
    ).toBe(409);
  });
  it("RET-01/INV-10/11: partial returns restore selectively and require separate refunds", async () => {
    const v = await product(5),
      sale = await checkout(v, 3),
      o = await order(sale.data.id),
      item = o.items[0];
    const a = await request("/admin/orders/" + o.id + "/returns", {
      item_id: item.id,
      quantity: 1,
      restock: true,
      reason: "Resellable",
    });
    expect(a.status, JSON.stringify(a.data)).toBe(200);
    expect(a.data.status).toBe("REFUND_PENDING");
    expect((await balance(v.id)).on_hand).toBe(3);
    expect(
      (
        await request("/admin/orders/" + o.id + "/returns", {
          item_id: item.id,
          quantity: 1,
          restock: false,
          reason: "Damaged item",
        })
      ).status,
    ).toBe(200);
    expect((await balance(v.id)).on_hand).toBe(3);
    expect(
      (
        await request("/admin/orders/" + o.id + "/returns", {
          item_id: item.id,
          quantity: 2,
          restock: true,
          reason: "Too many",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request("/admin/returns/" + a.data.id + "/refund", {
          method: "BANK_TRANSFER",
          verified: true,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("/admin/returns/" + a.data.id + "/refund", {
          method: "BANK_TRANSFER",
          verified: true,
        })
      ).status,
    ).toBe(409);
  });
  it("discounts preserve the last cent across partial refunds", async () => {
    const v = await product(3, 1999),
      sale = await checkout(v, 3, crypto.randomUUID(), { discount: 1000 });
    expect(sale.status, JSON.stringify(sale.data)).toBe(201);
    expect(sale.data.total).toBe(4997);
    const o = await order(sale.data.id),
      amounts = [];
    for (let i = 0; i < 3; i++) {
      const r = await request("/admin/orders/" + o.id + "/returns", {
        item_id: o.items[0].id,
        quantity: 1,
        restock: true,
        reason: "Partial return",
      });
      expect(r.status, JSON.stringify(r.data)).toBe(200);
      amounts.push(r.data.amount);
    }
    expect(amounts.reduce((s, a) => s + a, 0)).toBe(4997);
  });
  it("CASH-01: paid cash expenses affect cash, pending expenses do not", async () => {
    const before: any = await db
      .prepare("SELECT SUM(amount) AS amount FROM cash_movements")
      .first();
    const body = {
      description: "Test expense",
      category: "Services",
      amount: 1000,
      method: "CASH",
      paid: true,
      incurred_on: "2026-11-10",
    };
    expect((await request("/admin/expenses", body)).status).toBe(200);
    expect(
      (await request("/admin/expenses", { ...body, paid: false })).status,
    ).toBe(200);
    const after: any = await db
      .prepare("SELECT SUM(amount) AS amount FROM cash_movements")
      .first();
    expect(before.amount - after.amount).toBe(1000);
  });
  it("SEC-01/05: enforces RBAC, origin, cookies and revocation", async () => {
    const id = crypto.randomUUID(),
      token = crypto.randomUUID();
    const { hash } = await import("../src/server/core/db");
    await db
      .prepare("INSERT INTO users VALUES(?,?,?,?,?,1,?)")
      .bind(
        id,
        "Seller",
        "seller@example.com",
        "unused",
        "SELLER",
        new Date().toISOString(),
      )
      .run();
    await db
      .prepare("INSERT INTO sessions VALUES(?,?,?)")
      .bind(await hash(token), id, "2099-01-01T00:00:00.000Z")
      .run();
    expect(
      (
        await request(
          "/admin/reports",
          undefined,
          crypto.randomUUID(),
          "microstore_session=" + token,
        )
      ).status,
    ).toBe(403);
    expect(
      (
        await request(
          "/admin/categories",
          { name: "Attack" },
          crypto.randomUUID(),
          cookie,
          "https://evil.example",
        )
      ).status,
    ).toBe(403);
    expect(cookie).toContain("microstore_session=");
    const login = await request("/auth/login", {
      email: "owner@example.com",
      password: "Test-password-2026",
    });
    expect(login.response.headers.get("set-cookie")).toMatch(
      /HttpOnly; Secure; SameSite=Lax/,
    );
    const temporary = login.response.headers.get("set-cookie")!.split(";")[0];
    await request("/auth/logout", {}, crypto.randomUUID(), temporary);
    expect(
      (await request("/auth/me", undefined, crypto.randomUUID(), temporary))
        .status,
    ).toBe(401);
  });
  it("public catalog never exposes costs, and codes cannot track private data", async () => {
    const p = await request("/public/products");
    expect(p.status).toBe(200);
    expect(p.data.length).toBeGreaterThan(0);
    expect(p.data[0]).not.toHaveProperty("avg_cost");
    expect((await request("/public/track/MS-20261110-0001")).status).toBe(404);
  });
  it("database guards abort the whole batch even when an update matched no rows", async () => {
    const v = await product(2);
    await expect(
      db.batch([
        db
          .prepare("UPDATE inventory SET on_hand=on_hand-1 WHERE variant_id=?")
          .bind(v.id),
        db
          .prepare(
            "INSERT INTO transaction_guards SELECT CASE WHEN EXISTS(SELECT 1 FROM variants WHERE id=?) THEN 1 ELSE 0 END",
          )
          .bind("missing"),
      ]),
    ).rejects.toThrow();
    expect((await balance(v.id)).on_hand).toBe(2);
  });
  it("reports separate fulfilled sales, payments, refunds and costs", async () => {
    const result = await request(
      "/admin/reports?start=2026-01-01&end=2027-01-01",
    );
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    expect(result.data).toHaveProperty("sales");
    expect(result.data).toHaveProperty("returned");
    expect(result.data.payments).toBeInstanceOf(Array);
  });
  it("CASH-03: concurrent openings of one register allow only one session", async () => {
    const users = ["cashier-a", "cashier-b"];
    for (const id of users)
      await db
        .prepare("INSERT INTO users VALUES(?,?,?,?,?,1,?)")
        .bind(
          id,
          id,
          id + "@example.com",
          "unused",
          "SELLER",
          new Date().toISOString(),
        )
        .run();
    const results = await Promise.allSettled(
      users.map((id) =>
        db
          .prepare(
            "INSERT INTO cash_sessions(id,register_name,user_id,opening,opened_at) VALUES(?,?,?,?,?)",
          )
          .bind(
            crypto.randomUUID(),
            "Shared register",
            id,
            0,
            new Date().toISOString(),
          )
          .run(),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  });
  it("INV-01: duplicate SKUs and attribute combinations reject the complete product", async () => {
    const v = await product();
    const result = await request("/admin/products", {
      name: "Duplicate SKU",
      description: "",
      category_id: null,
      published: true,
      variants: [
        {
          sku: v.sku,
          attributes: "Unique",
          price: 100,
          cost: 50,
          minimum: 0,
          initial_stock: 1,
        },
      ],
    });
    expect(result.status).toBe(409);
    expect(
      await db
        .prepare("SELECT id FROM products WHERE name='Duplicate SKU'")
        .first(),
    ).toBeNull();
  });
  it("POS-04/PAY-01: manipulated totals and unverified bank payments cannot pass", async () => {
    const v = await product(2);
    expect(
      (
        await checkout(v, 1, crypto.randomUUID(), {
          method: "BANK_QR",
          verified: false,
          total: 1,
        })
      ).status,
    ).toBe(422);
    const tampered = await request("/pos/checkout", {
      items: [{ variant_id: v.id, quantity: 1, expected_price: 1 }],
      method: "CASH",
      received: 1,
      discount: 0,
    });
    expect(tampered.status).toBe(409);
    expect((await balance(v.id)).on_hand).toBe(2);
  });
  it("SEC-04: rejects active or metadata-bearing image input", async () => {
    const v = await product();
    const result = await request(
      "/admin/products/" + v.product_id + "/images",
      { svg: "<script>alert(1)</script>" },
    );
    expect(result.status).toBe(422);
  });
  it("concurrent identical intents return one persisted sale", async () => {
    const v = await product(5),
      key = crypto.randomUUID(),
      results = await Promise.all(
        Array.from({ length: 5 }, () => checkout(v, 1, key)),
      );
    expect(
      results.every((r) => [200, 201].includes(r.status)),
      JSON.stringify(results.map((r) => ({ status: r.status, data: r.data }))),
    ).toBe(true);
    expect(new Set(results.map((r) => r.data.id)).size).toBe(1);
    expect((await balance(v.id)).on_hand).toBe(4);
  });
  it("cancelling a paid order preserves a separate refund obligation", async () => {
    const v = await product(),
      o = await onlineOrder([v]);
    await transition(o.id, "CONFIRMED");
    expect(
      (
        await request("/admin/orders/" + o.id + "/payments", {
          method: "BANK_TRANSFER",
          verified: true,
          reference: crypto.randomUUID(),
        })
      ).status,
    ).toBe(200);
    await transition(o.id, "CANCELLED");
    const cancelled = await order(o.id);
    expect(cancelled.payment.amount).toBe(o.total);
    expect(cancelled.cancellation_refund).toBeNull();
    expect(
      (
        await request("/admin/orders/" + o.id + "/refund", {
          method: "BANK_TRANSFER",
          verified: true,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request("/admin/orders/" + o.id + "/refund", {
          method: "BANK_TRANSFER",
          verified: true,
        })
      ).status,
    ).toBe(409);
  });
  it("import preview writes nothing and rejects duplicate rows", async () => {
    const body = {
      rows: [
        {
          name: "Imported",
          sku: "IMPORT-1",
          attributes: "Unique",
          price: 100,
          cost: 50,
          initial_stock: 2,
          minimum: 0,
        },
      ],
    };
    const preview = await request("/admin/imports/products/preview", body);
    expect(preview.data.valid).toBe(true);
    expect(
      await db.prepare("SELECT id FROM variants WHERE sku='IMPORT-1'").first(),
    ).toBeNull();
    expect(
      (
        await request("/admin/imports/products/preview", {
          rows: [...body.rows, ...body.rows],
        })
      ).data.valid,
    ).toBe(false);
    expect((await request("/admin/imports/products/commit", body)).status).toBe(
      200,
    );
    expect((await request("/admin/imports/products/commit", body)).status).toBe(
      422,
    );
  });
  it("DEP-04 local: restores a separate database, reconciles stock and permits owner login", async () => {
    const restore = await testStore();
    try {
      const target = restore.env.DB;
      const triggers = (await target.prepare("SELECT name,sql FROM sqlite_schema WHERE type='trigger' ORDER BY rowid").all<{name:string;sql:string}>()).results;
      await target.batch(triggers.map(({name}) => target.prepare("DROP TRIGGER " + name)));
      const tables = (await target.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'store_migrations' ORDER BY rowid").all<{name:string}>()).results.map(row => row.name);
      await target.prepare("DELETE FROM branches").run();
      for (const table of [
        "branches",
        "users",
        "cash_sessions",
        ...tables.filter(
          (t) => !["branches", "users", "cash_sessions"].includes(t),
        ),
      ]) {
        if (
          [
            "sessions",
            "session_details",
            "rate_limits",
            "transaction_guards",
            "mfa_enrollments",
            "password_resets",
          ].includes(table)
        )
          continue;
        const data = await db.prepare("SELECT * FROM " + table).all();
        for (const row of data.results) {
          const columns = Object.keys(row);
          await target
            .prepare(
              "INSERT INTO " +
                table +
                "(" +
                columns.join(",") +
                ") VALUES(" +
                columns.map(() => "?").join(",") +
                ")",
            )
            .bind(...Object.values(row))
            .run();
        }
      }
      await target.batch(triggers.map(({sql}) => target.prepare(sql)));
      const violations = await target.prepare("PRAGMA foreign_key_check").all();
      expect(violations.results).toHaveLength(0);
      const mismatch = await target
        .prepare(
          "SELECT i.variant_id FROM inventory i WHERE i.on_hand<>COALESCE((SELECT SUM(delta) FROM inventory_movements m WHERE m.variant_id=i.variant_id),0)",
        )
        .all();
      expect(mismatch.results).toHaveLength(0);
      const response = await restore.fetch(new Request(
        base + "/api/v1/auth/login",
        {
          method: "POST",
          headers: { Origin: base, "Content-Type": "application/json" },
          body: JSON.stringify({
            email: "owner@example.com",
            password: "Test-password-2026",
          }),
        },
      ));
      expect(response.status).toBe(200);
      const media = new TextEncoder().encode("restore-test-object");
      await store.env.BUCKET.put("restore-fixture", media);
      const object = await store.env.BUCKET.get("restore-fixture");
      await restore.env.BUCKET.put("restore-fixture", await object!.arrayBuffer());
      expect(await (await restore.env.BUCKET.get("restore-fixture"))!.text()).toBe("restore-test-object");
    } finally {
      await restore.close();
    }
  }, 60000);
  it("POS-03/CASH-02: closes with an explicit difference and blocks sales after close", async () => {
    const open: any = await db
      .prepare(
        "SELECT * FROM cash_sessions WHERE user_id=? AND closed_at IS NULL",
      )
      .bind(owner)
      .first();
    const v = await product(1),
      result = await request("/admin/cash/sessions/" + open.id + "/close", {
        counted: 0,
        reason: "Test close difference",
      });
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    expect((await checkout(v)).status).toBe(409);
    expect((await balance(v.id)).on_hand).toBe(1);
    const closed: any = await db
      .prepare("SELECT * FROM cash_sessions WHERE id=?")
      .bind(open.id)
      .first();
    expect(closed.difference).toBe(-closed.expected);
  });
});
it("links repeat contacts, snapshots the delivery zone and refuses a retired variant at confirmation", async () => {
  const variant = await product(4, 900);
  const zone = crypto.randomUUID();
  await db.prepare("UPDATE store_config SET delivery_enabled=1 WHERE id=1").run();
  await db
    .prepare("INSERT INTO delivery_zones(id,name,fee,active) VALUES(?,?,?,1)")
    .bind(zone, "Centro original", 300)
    .run();
  const payload = {
    items: [{ variant_id: variant.id, quantity: 1, expected_price: 900 }],
    customer: { name: "Prueba Recurrente", phone: "71005566" },
    delivery_type: "DELIVERY", address: "Calle Central 123", zone_id: zone, expected_fee: 300,
  };
  const first = await request("/public/orders", payload);
  const second = await request("/public/orders", { ...payload, customer: { name: "prueba recurrente", phone: "59171005566" } });
  expect(first.status, JSON.stringify(first.data)).toBe(201);
  expect(second.status, JSON.stringify(second.data)).toBe(201);
  await db.prepare("UPDATE delivery_zones SET name='Nombre nuevo' WHERE id=?").bind(zone).run();
  const a = await order(first.data.id);
  const b = await order(second.data.id);
  expect(a.customer_id).toBe(b.customer_id);
  expect(b.customer_name).toBe("prueba recurrente");
  expect(a).toMatchObject({ delivery_zone_name: "Centro original", delivery_fee: 300, delivery_zone_id: zone });
  const history = await request("/admin/customers/" + a.customer_id + "/orders");
  expect(history.data.map((entry: { id: string }) => entry.id).sort()).toEqual([a.id, b.id].sort());
  const retired = await request("/admin/variants/" + variant.id + "/status", { active: false, version: variant.version, reason: "Se retiró la variante" });
  expect(retired.status, JSON.stringify(retired.data)).toBe(200);
  expect((await transition(a.id, "CONFIRMED")).status).toBe(409);
  expect((await balance(variant.id)).reserved).toBe(0);
});
describe("Money allocation", () => {
  it("allocates exact cents deterministically", () => {
    expect(
      allocateDiscount([1999, 2999], 1000).reduce((s, n) => s + n, 0),
    ).toBe(3998);
    expect(allocateDiscount([0, 0], 0)).toEqual([0, 0]);
    expect(() => allocateDiscount([100], 101)).toThrow();
  });
});
