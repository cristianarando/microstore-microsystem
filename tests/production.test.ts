import { beforeAll, afterAll, it, expect } from "vitest";
import { testStore, type TestStore } from "./helpers/store";
import type { Database, PreparedStatement } from "../src/runtime/contracts";
import { encode, decode } from "fast-png";
import { passwordHash, secondFactor } from "../src/server/modules/auth";
import { totp, seal, unseal } from "../src/server/core/crypto";
import { allocateDiscount } from "../src/server/core/contracts";
import { partialRefund } from "../src/shared/returns";
import { productStatements } from "../src/server/modules/catalog";
let store: TestStore,
  db: Database,
  cookie = "";
const origin = "http://localhost",
  password = "Production-test-2026",
  authSecret = "test-authentication-secret-with-32-plus-characters",
  backupSecret = "test-backup-secret-with-more-than-32-characters",
  operationsSecret = "test-operations-secret-with-more-than-32-characters";
const env = {
  AUTH_SECRET: authSecret,
  BACKUP_SECRET: backupSecret,
  OPERATIONS_SECRET: operationsSecret,
  TRACKING_SECRET: "test-stable-tracking-secret-with-at-least-32-characters",
  SETUP_TOKEN: "test-setup-token",
  INSTALLATION_ID: "production-test-source",
};
async function req(
  path: string,
  body?: unknown,
  options: {
    method?: string;
    cookie?: string;
    target?: TestStore;
    ops?: boolean;
    raw?: Uint8Array;
    key?: string;
  } = {},
) {
  const response = await (options.target ?? store).fetch(new Request(origin + path, {
    method:
      options.method ?? (body === undefined && !options.raw ? "GET" : "POST"),
    headers: {
      Origin: origin,
      Cookie: options.cookie ?? cookie,
      "Content-Type": options.raw ? "image/png" : "application/json",
      "Idempotency-Key": options.key ?? crypto.randomUUID(),
      ...(options.ops ? { "X-Microstore-Operations": operationsSecret } : {}),
    },
    ...(options.raw
      ? { body: Uint8Array.from(options.raw) }
      : body !== undefined
        ? { body: JSON.stringify(body) }
        : {}),
  }));
  let data: any;
  try {
    data = await response.clone().json();
  } catch {
    data = await response.clone().text();
  }
  return { status: response.status, data, response };
}
async function addUser(id: string, role = "OWNER") {
  await db
    .prepare("INSERT INTO users VALUES(?,?,?,?,?,1,?)")
    .bind(
      id,
      id,
      id + "@example.com",
      await passwordHash(password),
      role,
      new Date().toISOString(),
    )
    .run();
  return id;
}
async function login(id: string, otp?: string) {
  const r = await req("/api/v1/auth/login", {
    email: id + "@example.com",
    password,
    ...(otp ? { otp } : {}),
  });
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  return r.response.headers.get("set-cookie")!.split(";")[0];
}
async function product(name = "Production product", stock = 10, price = 1999) {
  const r = await req("/api/v1/admin/products", {
    name,
    description: "<script>Untrusted description</script>",
    category_id: null,
    published: true,
    variants: [
      {
        sku: crypto.randomUUID(),
        attributes: "Única",
        barcode: "",
        price,
        cost: 1000,
        minimum: 2,
        initial_stock: stock,
      },
    ],
  });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  return (await db
    .prepare(
      "SELECT v.*,p.version AS product_version,i.on_hand FROM variants v JOIN products p ON p.id=v.product_id JOIN inventory i ON i.variant_id=v.id WHERE product_id=?",
    )
    .bind(r.data.id)
    .first()) as any;
}
beforeAll(async () => {
  store = await testStore(env);
  db = store.env.DB;
  await addUser("owner");
  await db
    .prepare(
      "INSERT INTO store_config(id,name,whatsapp) VALUES(1,'Production test store','59170000000')",
    )
    .run();
  cookie = await login("owner");
}, 120000);
afterAll(async () => store?.close());
it("rejects equivalent named configurations before writing any inventory", async () => {
  const options = [{name:"RAM",value:"16 GB"},{name:"Color",value:"Negro"}];
  const variant = {sku:"DUP-AX-A", options, price:4500, cost:null, minimum:0, initial_stock:2};
  const response = await req("/api/v1/admin/products", {
    name:"Duplicate combination fixture", category_id:null, published:true,
    variants:[variant,{...variant,sku:"DUP-AX-B",options:[{name:"color",value:" NEGRO "},{name:"ram",value:"16 gb"}]}],
  });
  expect(response.status).toBe(422);
  expect(await db.prepare("SELECT COUNT(*) AS n FROM variants WHERE sku IN ('DUP-AX-A','DUP-AX-B')").first()).toEqual({n:0});
});
it("handles large integer discounts and cumulative partial refunds exactly", () => {
  const prices = [999999999999, 888888888888, 777777777777],
    discount = 99999999,
    nets = allocateDiscount(prices, discount);
  expect(nets.reduce((a, b) => a + b, 0)).toBe(
    prices.reduce((a, b) => a + b, 0) - discount,
  );
  let total = 0;
  for (let i = 0; i < 10000; i++)
    total += partialRefund(999999999999, 10000, i, 1);
  expect(total).toBe(999999999999);
});
it("keeps every discounted line nonnegative, including zero-price lines", () => {
  for (let a = 0; a <= 4; a++)
    for (let b = 0; b <= 4; b++)
      for (let c = 0; c <= 4; c++) {
        const prices = [a, b, c];
        for (let discount = 0; discount <= a + b + c; discount++) {
          const nets = allocateDiscount(prices, discount);
          expect(nets.reduce((sum, n) => sum + n, 0)).toBe(
            a + b + c - discount,
          );
          nets.forEach((net, index) => {
            expect(net).toBeGreaterThanOrEqual(0);
            expect(net).toBeLessThanOrEqual(prices[index]);
          });
        }
      }
});
it("encrypts and decrypts a large UTF-8 snapshot without argument-stack overflow", async () => {
  const value = JSON.stringify({
    notes: "Almacén 🛍️ — Bolivia ".repeat(20000),
  });
  const encrypted = await seal(value, backupSecret, "microstore-backup-v1");
  expect(await unseal(encrypted, backupSecret, "microstore-backup-v1")).toBe(
    value,
  );
});
it("paginates product names containing Unicode outside Latin-1", async () => {
  const first = await product("Unicode 🛍️ — A"),
    second = await product("Unicode 🛍️ — B");
  const page = await req("/api/v1/public/products?search=Unicode&limit=1");
  expect(page.status, JSON.stringify(page.data)).toBe(200);
  expect(page.data[0].id).toBe(first.id);
  const cursor = page.response.headers.get("X-Next-Cursor");
  expect(cursor).toBeTruthy();
  const next = await req(
    "/api/v1/public/products?search=Unicode&limit=1&cursor=" +
      encodeURIComponent(cursor!),
  );
  expect(next.status, JSON.stringify(next.data)).toBe(200);
  expect(next.data[0].id).toBe(second.id);
});
it("uses authenticated encryption and rejects tampered ciphertext", async () => {
  const encrypted = await seal("private fixture", authSecret, "fixture");
  expect(encrypted).not.toContain("private fixture");
  expect(await unseal(encrypted, authSecret, "fixture")).toBe(
    "private fixture",
  );
  await expect(
    unseal(encrypted, authSecret, "different-purpose"),
  ).rejects.toThrow();
});
it("adds, disables and reactivates variants without deleting history", async () => {
  const p = await product(),
    r = await req("/api/v1/admin/products/" + p.product_id + "/variants", {
      product_version: p.product_version,
      sku: "EXTRA-" + crypto.randomUUID(),
      attributes: "M / Verde",
      barcode: "12345678",
      price: 2000,
      cost: 1200,
      minimum: 1,
      initial_stock: 3,
    });
  expect(r.status, JSON.stringify(r.data)).toBe(201);
  expect(
    (
      await req("/api/v1/admin/variants/" + r.data.id + "/status", {
        active: false,
        version: 1,
      })
    ).status,
  ).toBe(200);
  const catalog = await req("/api/v1/public/products");
  expect(catalog.data.some((v: any) => v.id === r.data.id)).toBe(false);
  expect(
    (
      await req("/api/v1/admin/variants/" + r.data.id + "/status", {
        active: true,
        version: 2,
      })
    ).status,
  ).toBe(200);
  expect(
    (
      (await db
        .prepare("SELECT on_hand FROM inventory WHERE variant_id=?")
        .bind(r.data.id)
        .first()) as any
    ).on_hand,
  ).toBe(3);
});
it("returns stable keyset pages with no duplicate or missing products", async () => {
  const statements: PreparedStatement[] = [];
  for (let i = 0; i < 205; i++)
    statements.push(
      ...productStatements(
        db,
        {
          name: "Paged " + i,
          description: "",
          category_id: null,
          published: true,
          variants: [
            {
              sku: "PAGE-" + String(i).padStart(4, "0"),
              attributes: "Única",
              price: 100,
              cost: 50,
              minimum: 0,
              initial_stock: 0,
            },
          ],
        },
        "owner",
      ).statements,
    );
  for (let i = 0; i < statements.length; i += 100)
    await db.batch(statements.slice(i, i + 100));
  const found = new Set<string>();
  let cursor: string | null = null;
  do {
    const r = await req(
      "/api/v1/public/products?search=Paged&limit=17" +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
    );
    expect(r.status, JSON.stringify(r.data)).toBe(200);
    expect(r.data.length).toBeLessThanOrEqual(17);
    for (const p of r.data) {
      expect(found.has(p.id)).toBe(false);
      found.add(p.id);
      expect(p).not.toHaveProperty("avg_cost");
    }
    cursor = r.response.headers.get("X-Next-Cursor");
  } while (cursor);
  expect(found.size).toBe(205);
}, 30000);
it("recomputes quote totals and rejects disabled delivery methods", async () => {
  const p = await product();
  const body = {
    items: [{ variant_id: p.id, quantity: 2, expected_price: 1999 }],
    delivery_type: "PICKUP",
  };
  const quote = await req("/api/v1/public/quote", body);
  expect(quote.status, JSON.stringify(quote.data)).toBe(200);
  expect(quote.data.total).toBe(3998);
  await db.prepare("UPDATE store_config SET pickup_enabled=0 WHERE id=1").run();
  expect((await req("/api/v1/public/quote", body)).status).toBe(409);
  await db.prepare("UPDATE store_config SET pickup_enabled=1 WHERE id=1").run();
});
it("sanitizes real image pixels server-side and keeps expense attachments private", async () => {
  const p = await product(),
    png = encode({
      width: 2,
      height: 2,
      channels: 4,
      depth: 8,
      data: new Uint8Array(16).fill(255),
    });
  const r = await req(
    "/api/v1/admin/products/" + p.product_id + "/images",
    undefined,
    { raw: png },
  );
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  const image = await req("/api/v1/public/images/" + r.data.key, undefined, {
    cookie: "",
  });
  expect(image.status).toBe(200);
  expect(decode(new Uint8Array(await image.response.arrayBuffer())).width).toBe(
    2,
  );
  const expense = await req("/api/v1/admin/expenses", {
    description: "Private attachment expense",
    category: "Other",
    amount: 100,
    method: "BANK_TRANSFER",
    paid: false,
    incurred_on: "2026-11-10",
  });
  expect(expense.status).toBe(200);
  const a = await req(
    "/api/v1/admin/expenses/" + expense.data.id + "/attachments",
    undefined,
    { raw: png },
  );
  expect(a.status, JSON.stringify(a.data)).toBe(200);
  expect(
    (
      await req("/api/v1/admin/attachments/" + a.data.id, undefined, {
        cookie: "",
      })
    ).status,
  ).toBe(401);
  expect((await req("/api/v1/admin/attachments/" + a.data.id)).status).toBe(
    200,
  );
});
it("renders escaped product metadata, canonical links, sitemap and robots", async () => {
  const p = await product("SEO <img src=x onerror=alert(1)>");
  const page = await req("/producto/" + p.product_id, undefined, {
    cookie: "",
  });
  expect(page.status).toBe(200);
  expect(page.data).toContain("application/ld+json");
  expect(page.data).toContain('rel="canonical"');
  expect(page.data).toContain("&lt;img");
  expect(page.data).not.toContain("<script>Untrusted");
  expect((await req("/sitemap.xml")).data).toContain("sitemaps.org");
  expect((await req("/robots.txt")).data).toContain("Disallow: /admin");
});
it("enrolls MFA, rejects missing/reused codes and supports single-use recovery codes", async () => {
  await addUser("mfa-user");
  const session = await login("mfa-user"),
    enroll = await req(
      "/api/v1/account/mfa/enroll",
      { password },
      { cookie: session },
    );
  expect(enroll.status, JSON.stringify(enroll.data)).toBe(200);
  const confirmation = await req(
    "/api/v1/account/mfa/confirm",
    { code: await totp(enroll.data.secret) },
    { cookie: session },
  );
  expect(confirmation.status, JSON.stringify(confirmation.data)).toBe(200);
  expect(confirmation.data.recovery_codes).toHaveLength(10);
  const stored: any = await db
    .prepare("SELECT * FROM account_security WHERE user_id=?")
    .bind("mfa-user")
    .first();
  expect(stored.mfa_ciphertext).not.toContain(enroll.data.secret);
  expect(
    (
      await req("/api/v1/auth/login", {
        email: "mfa-user@example.com",
        password,
      })
    ).data.code,
  ).toBe("MFA_REQUIRED");
  const recovered = await login(
    "mfa-user",
    confirmation.data.recovery_codes[0],
  );
  expect(recovered).toContain("microstore_session=");
  expect(
    (
      await req("/api/v1/auth/login", {
        email: "mfa-user@example.com",
        password,
        otp: confirmation.data.recovery_codes[0],
      })
    ).status,
  ).toBe(401);
  const renewed = await req(
    "/api/v1/account/mfa/recovery-codes",
    { password, otp: confirmation.data.recovery_codes[1] },
    { cookie: session },
  );
  expect(renewed.status, JSON.stringify(renewed.data)).toBe(200);
  expect(renewed.data.recovery_codes).toHaveLength(10);
  expect(
    (
      await req("/api/v1/auth/login", {
        email: "mfa-user@example.com",
        password,
        otp: confirmation.data.recovery_codes[2],
      })
    ).status,
  ).toBe(401);
  expect(
    (
      await req(
        "/api/v1/account/mfa/disable",
        { password, otp: renewed.data.recovery_codes[0] },
        { cookie: session },
      )
    ).status,
  ).toBe(200);
}, 15000);
it("revokes sessions and changes own password without retaining old access", async () => {
  await addUser("account-user", "SELLER");
  const first = await login("account-user"),
    second = await login("account-user");
  const list = await req("/api/v1/account/sessions", undefined, {
    cookie: first,
  });
  expect(list.data).toHaveLength(2);
  const remote = list.data.find((s: any) => !s.current);
  expect(
    (
      await req(
        "/api/v1/account/sessions/" + remote.id + "/revoke",
        {},
        { cookie: first },
      )
    ).status,
  ).toBe(200);
  expect(
    (await req("/api/v1/auth/me", undefined, { cookie: second })).status,
  ).toBe(401);
  expect(
    (
      await req(
        "/api/v1/account/password",
        { current_password: password, new_password: "Changed-password-2026" },
        { cookie: first },
      )
    ).status,
  ).toBe(200);
  expect(
    (await req("/api/v1/auth/me", undefined, { cookie: first })).status,
  ).toBe(401);
  expect(
    (
      await req("/api/v1/auth/login", {
        email: "account-user@example.com",
        password: "Changed-password-2026",
      })
    ).status,
  ).toBe(200);
});
it("recovery links expire once used and revoke prior sessions", async () => {
  await addUser("recover-user", "SELLER");
  const session = await login("recover-user");
  const link = await req("/api/v1/account/recovery-links/recover-user", {
    password,
    reason: "Identity verified by store owner",
  });
  expect(link.status, JSON.stringify(link.data)).toBe(200);
  const token = new URL(link.data.url).hash.split("token=")[1],
    body = { token, password: "Recovered-password-2026" };
  expect(
    (await req("/api/v1/auth/recovery/confirm", body, { cookie: "" })).status,
  ).toBe(200);
  expect(
    (await req("/api/v1/auth/recovery/confirm", body, { cookie: "" })).status,
  ).toBe(422);
  expect(
    (await req("/api/v1/auth/me", undefined, { cookie: session })).status,
  ).toBe(401);
});
it("backs up encrypted records and images, restores an empty isolated database and reconciles", async () => {
  const cash = await req("/api/v1/admin/cash/sessions", {
    opening: 100,
    register_name: "Restorable closed register",
  });
  expect(cash.status).toBe(200);
  expect(
    (
      await req("/api/v1/admin/cash/movements", {
        amount: 50,
        reason: "Restore historical cash",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await req(`/api/v1/admin/cash/sessions/${cash.data.id}/close`, {
        counted: 150,
        reason: "Verified historical close",
      })
    ).status,
  ).toBe(200);
  const r = await req(
    "/api/v1/operations/backup",
    {},
    { ops: true, cookie: "" },
  );
  expect(r.status, JSON.stringify(r.data)).toBe(200);
  const snapshot = await req(
      "/api/v1/operations/backups/" + r.data.id + "/download",
      undefined,
      { ops: true, cookie: "" },
    ),
    manifest = await req(
      "/api/v1/operations/backups/" + r.data.id + "/manifest",
      undefined,
      { ops: true, cookie: "" },
    );
  expect(typeof snapshot.data).toBe("string");
  expect(snapshot.data).not.toContain("Production test store");
  const target = await testStore({ ...env, INSTALLATION_ID: "isolated-restore" });
  try {
    const targetDb = target.env.DB;
    const start = await req(
      "/api/v1/operations/restore/start",
      { snapshot: snapshot.data, expected_source: "production-test-source" },
      { ops: true, cookie: "", target },
    );
    expect(start.status, JSON.stringify(start.data)).toBe(200);
    let step: any;
    do {
      step = await req(
        "/api/v1/operations/restore/" + start.data.job_id + "/step",
        {},
        { ops: true, cookie: "", target },
      );
      expect(step.status, JSON.stringify(step.data)).toBe(200);
    } while (!step.data.done);
    for (const media of manifest.data.media) {
      const file = await req(
        "/api/v1/operations/backups/" +
          r.data.id +
          "/media?key=" +
          encodeURIComponent(media.key),
        undefined,
        { ops: true, cookie: "" },
      );
      const uploaded = await req(
        "/api/v1/operations/restore/" +
          start.data.job_id +
          "/media?key=" +
          encodeURIComponent(media.key),
        undefined,
        {
          ops: true,
          cookie: "",
          target,
          raw: new Uint8Array(await file.response.arrayBuffer()),
        },
      );
      expect(uploaded.status, JSON.stringify(uploaded.data)).toBe(200);
    }
    const finish = await req(
      "/api/v1/operations/restore/" + start.data.job_id + "/finish",
      {},
      { ops: true, cookie: "", target },
    );
    expect(finish.status, JSON.stringify(finish.data)).toBe(200);
    expect(finish.data.integrity.ok).toBe(true);
    expect(
      await targetDb
        .prepare(
          "SELECT expected,counted,difference FROM cash_sessions WHERE id=?",
        )
        .bind(cash.data.id)
        .first(),
    ).toEqual({ expected: 150, counted: 150, difference: 0 });
    const ownerLogin = await req(
      "/api/v1/auth/login",
      { email: "owner@example.com", password },
      { target, cookie: "" },
    );
    expect(ownerLogin.status, JSON.stringify(ownerLogin.data)).toBe(200);
    expect(
      (
        (await targetDb
          .prepare("SELECT maintenance_mode FROM store_config")
          .first()) as any
      ).maintenance_mode,
    ).toBe(1);
    expect(
      (
        await req(
          "/api/v1/operations/restore/start",
          {
            snapshot: snapshot.data,
            expected_source: "production-test-source",
          },
          { ops: true, cookie: "", target },
        )
      ).status,
    ).toBe(409);
  } finally {
    await target.close();
  }
}, 120000);
it("blocks financial writes in maintenance while preserving authorized configuration access", async () => {
  await db
    .prepare("UPDATE store_config SET maintenance_mode=1 WHERE id=1")
    .run();
  const r = await req("/api/v1/admin/categories", { name: "Blocked" });
  expect(r.status).toBe(503);
  expect((await req("/api/v1/admin/config")).status).toBe(200);
  await db
    .prepare("UPDATE store_config SET maintenance_mode=0 WHERE id=1")
    .run();
});
it("invalidates outstanding recovery links and MFA enrollments when a password changes", async () => {
  await addUser("stale-recovery", "SELLER");
  const session = await login("stale-recovery");
  const enrollment = await req(
    "/api/v1/account/mfa/enroll",
    { password },
    { cookie: session },
  );
  expect(enrollment.status).toBe(200);
  const link = await req("/api/v1/account/recovery-links/stale-recovery", {
    password,
    reason: "Verified identity before credential rotation",
  });
  expect(link.status).toBe(200);
  const changed = await req(
    "/api/v1/account/password",
    {
      current_password: password,
      new_password: "Rotated-credential-2026",
    },
    { cookie: session },
  );
  expect(changed.status).toBe(200);
  const reset = await req(
    "/api/v1/auth/recovery/confirm",
    {
      token: new URL(link.data.url).hash.split("token=")[1],
      password: "Unwanted-credential-2026",
    },
    { cookie: "" },
  );
  expect(reset.status, JSON.stringify(reset.data)).toBe(422);
  expect(
    await db
      .prepare("SELECT * FROM mfa_enrollments WHERE user_id=?")
      .bind("stale-recovery")
      .first(),
  ).toBeNull();
}, 15000);
it("enforces enabled payment methods when collecting an online order", async () => {
  const p = await product("Payment setting regression");
  const order = await req(
    "/api/v1/public/orders",
    {
      items: [{ variant_id: p.id, quantity: 1, expected_price: p.price }],
      customer: { name: "Payment test", phone: "70000000" },
      delivery_type: "PICKUP",
    },
    { cookie: "" },
  );
  expect(order.status, JSON.stringify(order.data)).toBe(201);
  expect(
    (
      await req(`/api/v1/admin/orders/${order.data.id}/transition`, {
        status: "CONFIRMED",
        version: 1,
      })
    ).status,
  ).toBe(200);
  await db
    .prepare("UPDATE store_config SET payment_transfer=0 WHERE id=1")
    .run();
  try {
    const rejected = await req(
      `/api/v1/admin/orders/${order.data.id}/payments`,
      { method: "BANK_TRANSFER", verified: true },
    );
    expect(rejected.status, JSON.stringify(rejected.data)).toBe(409);
    expect(
      await db
        .prepare("SELECT id FROM payments WHERE order_id=?")
        .bind(order.data.id)
        .first(),
    ).toBeNull();
  } finally {
    await db
      .prepare("UPDATE store_config SET payment_transfer=1 WHERE id=1")
      .run();
  }
});
it("completes and returns a discounted POS basket containing a free line", async () => {
  const variants = await Promise.all([
    product("Small price A", 1, 1),
    product("Small price B", 1, 1),
    product("Free line", 1, 0),
  ]);
  expect(
    (
      await req("/api/v1/admin/cash/sessions", {
        opening: 0,
        register_name: "Discount regression",
      })
    ).status,
  ).toBe(200);
  const sale = await req("/api/v1/pos/checkout", {
    items: variants.map((v) => ({
      variant_id: v.id,
      quantity: 1,
      expected_price: v.price,
    })),
    method: "CASH",
    received: 1,
    discount: 1,
  });
  expect(sale.status, JSON.stringify(sale.data)).toBe(201);
  expect(sale.data.total).toBe(1);
  const order = await req(`/api/v1/admin/orders/${sale.data.id}`);
  let refunded = 0;
  for (const item of order.data.items) {
    const result = await req(`/api/v1/admin/orders/${sale.data.id}/returns`, {
      item_id: item.id,
      quantity: 1,
      restock: true,
      reason: "Full return of discounted basket",
    });
    expect(result.status, JSON.stringify(result.data)).toBe(200);
    refunded += result.data.amount;
  }
  expect(refunded).toBe(1);
  expect((await req("/api/v1/admin/integrity")).data.ok).toBe(true);
});
it("rejects a login proof when MFA was enabled after the proof was read", async () => {
  await addUser("mfa-race", "SELLER");
  const proof = await secondFactor(db, "mfa-race", undefined, authSecret);
  await db
    .prepare(
      "UPDATE account_security SET mfa_enabled=1,mfa_ciphertext=? WHERE user_id=?",
    )
    .bind(
      await seal("JBSWY3DPEHPK3PXP", authSecret, "mfa:mfa-race"),
      "mfa-race",
    )
    .run();
  // Simulate the write occurring between factor verification and session creation.
  await expect(
    db.batch([...proof, db.prepare("DELETE FROM transaction_guards")]),
  ).rejects.toThrow();
});
it.each(["password", "status"])(
  "invalidates recovery links when the owner changes employee %s",
  async (operation) => {
    const id = "owner-rotation-" + operation;
    await addUser(id, "SELLER");
    const issued = await req("/api/v1/account/recovery-links/" + id, {
      password,
      reason: "Verified test identity",
    });
    expect(issued.status).toBe(200);
    const change = await req(
      `/api/v1/admin/team/${id}/${operation}`,
      operation === "password"
        ? {
            current_password: password,
            password: "Owner-rotated-2026",
            reason: "Owner credential rotation",
          }
        : { active: false },
    );
    expect(change.status).toBe(200);
    if (operation === "status")
      expect(
        (await req(`/api/v1/admin/team/${id}/status`, { active: true })).status,
      ).toBe(200);
    const reset = await req(
      "/api/v1/auth/recovery/confirm",
      {
        token: new URL(issued.data.url).hash.split("token=")[1],
        password: "Obsolete-reset-2026",
      },
      { cookie: "" },
    );
    expect(reset.status, JSON.stringify(reset.data)).toBe(422);
  },
);
