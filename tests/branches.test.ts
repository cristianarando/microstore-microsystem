import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { transfer as restoreArchive } from "./helpers/transfer";
import { listenStore } from "../src/runtime/http";
import { beginBackup, createBackup } from "../src/server/modules/operations";
import { afterEach, beforeEach, expect, it } from "vitest";
import { testStore, type TestStore } from "./helpers/store";
import { one, rows } from "../src/server/core/db";
import { mapCsv, openCsv } from "../src/client/features/catalog/catalog-csv";
import { integrity } from "../src/server/modules/operations/integrity";

let store: TestStore, cookie: string;
const origin = "http://localhost";
const password = "Test-cashier-password-2026";
type Options = {
  branch?: string;
  cookie?: string;
  key?: string;
  method?: string;
};
async function request(path: string, body?: unknown, o: Options = {}) {
  const response = await store.fetch(
    new Request(origin + "/api/v1" + path, {
      method: o.method ?? (body === undefined ? "GET" : "POST"),
      headers: {
        Origin: origin,
        Cookie: o.cookie ?? cookie,
        "Content-Type": "application/json",
        "Idempotency-Key": o.key ?? crypto.randomUUID(),
        ...(o.branch ? { "X-Branch-Id": o.branch } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
  const data = response.headers.get("Content-Type")?.includes("text/csv")
    ? await response.text()
    : await response.json();
  return { response, data };
}
async function ok(path: string, body?: unknown, o?: Options) {
  const { response, data } = await request(path, body, o);
  expect(response.ok, JSON.stringify(data)).toBe(true);
  return data;
}
async function login(email: string) {
  const { response } = await request("/auth/login", { email, password });
  expect(response.status).toBe(200);
  return response.headers.get("set-cookie")!.split(";")[0];
}
const contact = {
  address: "Calle 10",
  whatsapp: "59171234567",
  hours: "9 a 18",
  active: true,
  pickup_enabled: true,
  delivery_enabled: true,
};
beforeEach(async () => {
  cookie = "";
  store = await testStore({
    SETUP_TOKEN: "installation-token",
    AUTH_SECRET: "isolated-auth-secret-".repeat(3),
    TRACKING_SECRET: "isolated-tracking-".repeat(3),
  });
  await ok("/auth/setup", {
    name: "Propietario",
    store_name: "Prueba",
    email: "owner@example.org",
    password,
    token: "installation-token",
  });
  cookie = await login("owner@example.org");
  await ok(
    "/admin/branches/principal",
    { name: "Centro", ...contact },
    { method: "PATCH" },
  );
});
afterEach(async () => {
  await store.close();
});
async function product(
  sku: string,
  stock: number,
  price = 2500,
  branch = "principal",
) {
  const { id } = await ok(
    "/admin/products",
    {
      name: sku,
      category_id: null,
      published: true,
      variants: [{ sku, price, minimum: 0, cost: 1000, initial_stock: stock }],
    },
    { branch },
  );
  const variant = await one(
    store.env.DB,
    "SELECT id FROM variants WHERE product_id=?",
    id,
  );
  return { id, variant_id: variant!.id, expected_price: price, quantity: 1 };
}
const pickup = (items: any[], branch_id?: string) => ({
  items,
  branch_id,
  customer: { name: "Ana", phone: "71234568" },
  delivery_type: "PICKUP",
});
const open = (o?: Options) =>
  ok("/admin/cash/sessions", { register_name: "Caja 1", opening: 10000 }, o);
const sale = (items: any[], extra = {}) => ({
  items,
  method: "CASH",
  received: 100000,
  discount: 0,
  ...extra,
});

it("round-trips both catalog formats and changes only the indicated SKU fields", async () => {
  const v = await product("CSV-25", 8);
  for (const resource of ["catalog", "products"]) {
    const file = openCsv(
      await ok("/admin/exports/" + resource + "?format=csv"),
    );
    const parsed = mapCsv(file, "create");
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0]).toMatchObject({
      price: 2500,
      initial_stock: 8,
      cost: 1000,
    });
    const fresh = await testStore({
      SETUP_TOKEN: "installation-token",
      AUTH_SECRET: store.env.AUTH_SECRET,
    });
    try {
      const imported = parsed.rows;
      // Use a separate catalog and login so the original SKU remains unchanged.
      const original = store,
        oldCookie = cookie;
      store = fresh;
      try {
        await ok("/auth/setup", {
          name: "Dueño",
          store_name: "Copia",
          email: "copy@example.org",
          password,
          token: "installation-token",
        });
        cookie = await login("copy@example.org");
        const body = { rows: imported },
          key = crypto.randomUUID();
        expect((await ok("/admin/imports/products/preview", body)).valid).toBe(
          true,
        );
        expect(
          await ok("/admin/imports/products/commit", body, { key }),
        ).toEqual(await ok("/admin/imports/products/commit", body, { key }));
        expect((await ok("/admin/products"))[0]).toMatchObject({
          on_hand: 8,
          avg_cost: 1000,
          price: 2500,
        });
      } finally {
        store = original;
        cookie = oldCookie;
      }
    } finally {
      await fresh.close();
    }
  }
  const order = await ok("/public/orders", pickup([v]));
  await ok("/admin/orders/" + order.id + "/transition", {
    status: "CONFIRMED",
    version: 1,
  });
  const untouched = await product("CSV-BLANK", 2);
  const before = await rows(
    store.env.DB,
    "SELECT * FROM inventory_movements ORDER BY id",
  );
  const file = openCsv("sku,precio_bs,minimo_unidades\nCSV-25,0,\nCSV-BLANK,,");
  const update = { mode: "update", rows: mapCsv(file, "update").rows };
  const k = crypto.randomUUID();
  await ok("/admin/imports/products/commit", update, { key: k });
  await ok("/admin/imports/products/commit", update, { key: k });
  const updated = await ok("/admin/products");
  expect(
    updated.find((row: any) => row.id === untouched.variant_id),
  ).toMatchObject({ price: 2500, version: 1 });
  expect(updated.find((row: any) => row.id === v.variant_id)).toMatchObject({
    price: 0,
    on_hand: 8,
    reserved: 1,
    avg_cost: 1000,
  });
  expect(
    await rows(store.env.DB, "SELECT * FROM inventory_movements ORDER BY id"),
  ).toEqual(before);
  expect(
    mapCsv(openCsv("sku,price\nCSV-25,25"), "update").errors.length,
  ).toBeGreaterThan(0);
});

it("isolates concurrent stock, tickets, payments, transfers, reports and cashier permissions", async () => {
  await store.env.DB.prepare(
    "INSERT INTO customers VALUES('legacy-contact','Ana','71234568','2020')",
  ).run();
  const south = (
    await ok("/admin/branches", {
      name: "Sur",
      ...contact,
      whatsapp: "59176543210",
    })
  ).id;
  const v = await product("SODA", 6, 10000);
  await open();
  await ok("/admin/team", {
    name: "Caja Sur",
    email: "sur@example.org",
    password,
    role: "SELLER",
    branches: [south],
  });
  const sur = { cookie: await login("sur@example.org"), branch: south };
  expect(await ok("/admin/customers")).toEqual([
    expect.objectContaining({ id: "legacy-contact" }),
  ]);
  expect(await ok("/admin/customers", undefined, sur)).toEqual([]);
  await open(sur);
  const transfer = await ok("/admin/transfers", {
    variant_id: v.variant_id,
    destination: south,
    quantity: 5,
  });
  const receive = "/admin/transfers/" + transfer.id + "/receive";
  await ok(receive, {}, { branch: south });
  await ok(receive, {}, { branch: south });
  const local = await ok("/admin/products", undefined, sur);
  expect(local[0]).toMatchObject({ on_hand: 5 });
  const held = (await ok("/pos/held", { name: "Ana", items: [v] })).id;
  expect(await ok("/pos/held", undefined, sur)).toEqual([]);
  const mix = sale([v], {
    payments: [
      { method: "CASH", amount: 3000 },
      { method: "BANK_QR", amount: 7000, verified: true },
    ],
    held_id: held,
    received: 5000,
  });
  const k = crypto.randomUUID(),
    k2 = crypto.randomUUID();
  const [first, second, surSale] = await Promise.all([
    request("/pos/checkout", mix, { key: k }),
    request("/pos/checkout", mix, { key: k2 }),
    request("/pos/checkout", sale([v]), sur),
  ]);
  expect(
    [first.response.status, second.response.status].sort(),
    JSON.stringify([
      first.data,
      second.data,
      surSale.data,
      await rows(store.env.DB, "SELECT * FROM inventory"),
    ]),
  ).toEqual([201, 409]);
  expect(surSale.response.status).toBe(201);
  const winner = first.response.ok ? first : second;
  expect(
    await ok("/pos/checkout", mix, { key: first.response.ok ? k : k2 }),
  ).toEqual(winner.data);
  expect(winner.data.change).toBe(2000);
  expect((await ok("/admin/cash/current")).current.current_expected).toBe(
    13000,
  );
  expect((await ok("/admin/products", undefined, sur))[0].on_hand).toBe(4);
  expect(
    (await request("/admin/orders/" + winner.data.id, undefined, sur)).response
      .status,
  ).toBe(404);
  expect(
    (await request("/admin/orders", undefined, { ...sur, branch: "principal" }))
      .response.status,
  ).toBe(403);
  expect(await ok("/pos/held")).toEqual([]);
  const consolidated = await ok("/admin/reports?consolidated=1");
  expect(consolidated.sales).toBe(
    (await ok("/admin/reports")).sales +
      (await ok("/admin/reports", undefined, { branch: south })).sales,
  );
  expect((await integrity(store.env.DB)).ok).toBe(true);
});

it("keeps the last counted balance, settles exchanges once and reconciles concurrent counts", async () => {
  const bread = await product("PAN", 8, 500),
    drink = await product("BEBIDA", 8, 2500);
  await open();
  const path = "/admin/products/" + bread.id + "/counting";
  await ok(path, { counted: false });
  expect(
    await one(
      store.env.DB,
      "SELECT delta,reason,u.name AS actor,m.created_at FROM inventory_movements m JOIN users u ON u.id=m.actor_id WHERE type='COUNT_PAUSED'",
    ),
  ).toMatchObject({
    delta: 0,
    reason: "Último saldo conocido: 8",
    actor: "Propietario",
    created_at: expect.any(String),
  });
  const saleResult = await ok("/pos/checkout", sale([bread, drink]));
  expect(
    await one(
      store.env.DB,
      "SELECT on_hand FROM inventory WHERE variant_id=?",
      bread.variant_id,
    ),
  ).toEqual({ on_hand: 8 });
  await ok(path, {
    counted: true,
    balances: [
      { variant_id: bread.variant_id, branch_id: "principal", quantity: 5 },
    ],
  });
  expect(
    await one(
      store.env.DB,
      "SELECT delta FROM inventory_movements WHERE type='COUNT_REACTIVATION'",
    ),
  ).toEqual({ delta: -3 });
  const started = await ok("/admin/stock-counts", {
    variant_id: drink.variant_id,
  });
  await ok("/pos/checkout", sale([drink]));
  await ok("/admin/stock-counts/" + started.id + "/apply", { quantity: 5 });
  expect(
    await one(
      store.env.DB,
      "SELECT on_hand FROM inventory WHERE variant_id=?",
      drink.variant_id,
    ),
  ).toEqual({ on_hand: 4 });
  const order = await ok("/admin/orders/" + saleResult.id);
  const body = {
    item_id: order.items.find((i: any) => i.variant_id === drink.variant_id).id,
    quantity: 1,
    restock: true,
    reason: "Cambio probado",
    exchange: {
      variant_id: bread.variant_id,
      expected_price: 500,
      expected_difference: -2000,
      method: "CASH",
      verified: true,
    },
  };
  const k = crypto.randomUUID(),
    route = "/admin/orders/" + order.id + "/returns";
  const result = await ok(route, body, { key: k });
  expect(await ok(route, body, { key: k })).toEqual(result);
  expect(
    await one(
      store.env.DB,
      "SELECT amount FROM refunds WHERE return_id=?",
      result.id,
    ),
  ).toEqual({ amount: 2000 });
  expect(
    (
      await request("/admin/returns/" + result.id + "/refund", {
        method: "CASH",
        verified: true,
      })
    ).response.status,
  ).toBe(409);
  expect((await integrity(store.env.DB)).ok).toBe(true);
});

it("restores a verified external copy with the branch, receipt, objects, payments and ledger in a clean installation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "microstore-external-"));
  store.env.EXTERNAL_BACKUP_DIR = directory;
  store.env.BACKUP_SECRET = crypto.randomUUID();
  store.env.INSTALLATION_ID = "branch-source";
  const target = await testStore({
    BACKUP_SECRET: store.env.BACKUP_SECRET,
    OPERATIONS_SECRET: crypto.randomUUID(),
    INSTALLATION_ID: "branch-target",
  });
  const http = await listenStore(target, { port: 0 });
  try {
    const south = (await ok("/admin/branches", { name: "Sur", ...contact })).id;
    const v = await product("ARCHIVE", 8, 10000, south);
    const image = await readFile("public/icon-192.png");
    await store.env.BUCKET.put("catalog.png", image);
    await store.env.DB.prepare(
      "UPDATE products SET image_key='catalog.png' WHERE id=?",
    )
      .bind(v.id)
      .run();
    await open({ branch: south });
    const receipt = await ok(
      "/pos/checkout",
      sale([v], {
        payments: [
          { method: "CASH", amount: 3000 },
          { method: "BANK_QR", amount: 7000, verified: true },
        ],
        received: 3000,
      }),
      { branch: south },
    );
    const run = await beginBackup(store.env);
    await createBackup(store.env, run);
    expect((await ok("/admin/backups")).external.last.status).toBe("COMPLETED");
    const restored = await restoreArchive({
      directory: join(directory, run),
      target: {
        url: http.url,
        operations_secret: target.env.OPERATIONS_SECRET,
      },
    });
    expect(restored.restoration.integrity.ok).toBe(true);
    const list = [
      "branches",
      "products",
      "inventory",
      "payments",
      "cash_movements",
      "inventory_movements",
      "orders",
    ];
    for (const table of list)
      expect(
        await rows(target.env.DB, "SELECT * FROM " + table + " ORDER BY rowid"),
      ).toEqual(
        await rows(store.env.DB, "SELECT * FROM " + table + " ORDER BY rowid"),
      );
    expect(
      await one(
        target.env.DB,
        "SELECT total,branch_id FROM orders WHERE id=?",
        receipt.id,
      ),
    ).toEqual({ total: 10000, branch_id: south });
    expect(
      Buffer.from(
        await (await target.env.BUCKET.get("catalog.png"))!.arrayBuffer(),
      ),
    ).toEqual(image);
    store.env.EXTERNAL_BACKUP_DIR = join(directory, "unmounted");
    await createBackup(store.env, await beginBackup(store.env));
    const state = (await ok("/admin/backups")).external;
    expect(state.last.status).toBe("FAILED");
    expect(state.last_valid).toBeTruthy();
  } finally {
    await http.close();
    await rm(directory, { recursive: true, force: true });
  }
});

it("routes delivery and pickup, filters live notices, and blocks mode changes during transfers and reservations", async () => {
  const south = (
    await ok("/admin/branches", {
      name: "Sur",
      ...contact,
      whatsapp: "59176543210",
    })
  ).id;
  const v = await product("WEB", 8);
  const t = await ok("/admin/transfers", {
    destination: south,
    variant_id: v.variant_id,
    quantity: 3,
  });
  const counting = "/admin/products/" + v.id + "/counting";
  expect((await request(counting, { counted: false })).data.detail).toContain(
    t.id,
  );
  await ok("/admin/transfers/" + t.id + "/receive", {}, { branch: south });
  const zone = await ok("/admin/delivery-zones", {
    name: "Zona sur",
    fee: 300,
    branch_id: south,
  });
  await ok("/admin/team", {
    name: "Caja Centro",
    email: "centro@example.org",
    password,
    role: "SELLER",
    branches: ["principal"],
  });
  const cashier = await login("centro@example.org"),
    abort = new AbortController();
  const stream = await store.fetch(
    new Request(origin + "/api/v1/admin/orders/events", {
      headers: { Cookie: cashier },
      signal: abort.signal,
    }),
  );
  const reader = stream.body!.getReader();
  try {
    await reader.read();
    const body = {
      ...pickup([v]),
      delivery_type: "DELIVERY",
      zone_id: zone.id,
      address: "Calle 12345",
    };
    expect((await ok("/public/quote", body)).total).toBe(2800);
    const delivery = await ok("/public/orders", body);
    expect(delivery.whatsapp_url).toContain("59176543210");
    const center = await ok("/public/orders", pickup([v], "principal"));
    const notice = new TextDecoder().decode((await reader.read()).value);
    expect(notice).toContain(center.code);
    expect(notice).not.toContain(delivery.code);
    const route = "/admin/orders/" + delivery.id + "/transition";
    await ok(route, { status: "CONFIRMED", version: 1 }, { branch: south });
    expect((await request(counting, { counted: false })).data.detail).toContain(
      delivery.code,
    );
    expect(
      (await ok("/admin/products", undefined, { branch: south }))[0].reserved,
    ).toBe(1);
    expect((await ok("/admin/products"))[0].reserved).toBe(0);
    const config = await ok("/admin/config");
    await ok(
      "/admin/config",
      {
        ...config,
        pickup_enabled: true,
        delivery_enabled: true,
        payment_cash: true,
        payment_transfer: true,
        payment_qr: true,
        maintenance_mode: false,
        orders_enabled: false,
        catalog_enabled: true,
        pos_enabled: false,
      },
      { method: "PATCH" },
    );
    expect((await ok("/public/products"))[0].sku).toBe("WEB");
    expect((await request("/public/orders", body)).response.status).toBe(409);
    await ok(
      "/admin/orders/" + delivery.id + "/payments",
      { method: "BANK_QR", verified: true },
      { branch: south },
    );
    await ok(route, { status: "READY", version: 2 }, { branch: south });
    await ok(
      route,
      { status: "OUT_FOR_DELIVERY", version: 3 },
      { branch: south },
    );
    await ok(route, { status: "FULFILLED", version: 4 }, { branch: south });
    expect(
      (await ok("/public/track/" + delivery.tracking_url.split("/").pop()))
        .status,
    ).toBe("FULFILLED");
    expect(
      (await ok("/admin/products", undefined, { branch: south }))[0],
    ).toMatchObject({ on_hand: 2, reserved: 0 });
    expect((await ok("/admin/products"))[0].on_hand).toBe(5);
    await open();
    expect((await request("/pos/checkout", sale([v]))).data.code).toBe(
      "POS_DISABLED",
    );
  } finally {
    abort.abort();
    await reader.cancel();
  }
});

it("pauses new carts when the catalog closes, while staff, tracking, retry and POS continue", async () => {
  const v = await product("ANTIGUO", 8);
  const cart = pickup([v]);
  expect((await ok("/public/quote", cart)).total).toBe(2500);
  const key = crypto.randomUUID();
  const pending = await ok("/public/orders", cart, { key });
  const config = await ok("/admin/config");
  const settings = {
    name: config.name,
    whatsapp: config.whatsapp,
    address: config.address,
    hours: config.hours,
    privacy: config.privacy,
    terms: config.terms,
    primary_color: config.primary_color,
  };
  await ok(
    "/admin/config",
    {
      ...settings,
      version: config.version,
      catalog_enabled: false,
      orders_enabled: true,
      pos_enabled: true,
    },
    { method: "PATCH" },
  );
  expect(await ok("/public/store")).toMatchObject({
    catalog_enabled: 0,
    orders_enabled: 0,
    pos_enabled: 1,
    pickup_enabled: 0,
    delivery_enabled: 0,
  });
  expect((await request("/public/products")).response.status).toBe(404);
  expect((await request("/public/quote", cart)).response.status).toBe(409);
  expect((await request("/public/orders", cart)).response.status).toBe(409);
  expect(await ok("/public/orders", cart, { key })).toEqual(pending);
  const tracking = "/public/track/" + pending.tracking_url.split("/").pop();
  expect((await ok(tracking)).status).toBe("PENDING_CONFIRMATION");
  await ok("/admin/orders/" + pending.id + "/transition", {
    status: "CONFIRMED",
    version: 1,
  });
  expect((await ok(tracking)).status).toBe("CONFIRMED");
  await open();
  const receipt = await ok("/pos/checkout", sale([v]));
  expect(receipt.total).toBe(2500);
  await ok(
    "/admin/config",
    {
      ...settings,
      version: (await ok("/admin/config")).version,
      catalog_enabled: true,
      orders_enabled: false,
    },
    { method: "PATCH" },
  );
  expect((await ok("/public/products"))[0].sku).toBe("ANTIGUO");
  expect((await request("/public/orders", cart)).response.status).toBe(409);
});

it("checks mixed tender amounts and verification, and refunds one unit after the original shift closes", async () => {
  const item = await product("CAJA", 8),
    shift = await open();
  const lines = [{ ...item, quantity: 4 }];
  const cash = { method: "CASH", amount: 3000 };
  const qr = { method: "BANK_QR", amount: 7000, verified: true };
  for (const parts of [
    [cash, { ...qr, amount: 6500 }],
    [cash, { ...qr, verified: false }],
    [cash, { ...cash, amount: 7000 }],
  ]) {
    expect(
      (
        await request(
          "/pos/checkout",
          sale(lines, { payments: parts, received: 3000 }),
        )
      ).response.status,
    ).toBe(422);
  }
  const key = crypto.randomUUID(),
    body = sale(lines, { payments: [cash, qr], received: 5000 });
  const sold = await ok("/pos/checkout", body, { key });
  const { current } = await ok("/admin/cash/current");
  expect(JSON.parse(current.tender_totals)).toEqual({
    CASH: 3000,
    BANK_QR: 7000,
  });
  await ok("/admin/cash/sessions/" + shift.id + "/close", {
    counted: 13000,
    expected_balance: 13000,
  });
  const next = await open();
  expect(await ok("/pos/checkout", body, { key })).toEqual(sold);
  expect(sold.session_id).toBe(shift.id);
  const detail = await ok("/admin/orders/" + sold.id);
  const returned = await ok("/admin/orders/" + sold.id + "/returns", {
    item_id: detail.items[0].id,
    quantity: 1,
    restock: true,
    reason: "Devuelve una unidad",
  });
  const refundKey = crypto.randomUUID(),
    refundPath = "/admin/returns/" + returned.id + "/refund";
  const refundBody = { method: "BANK_QR", verified: true };
  expect(await ok(refundPath, refundBody, { key: refundKey })).toEqual(
    await ok(refundPath, refundBody, { key: refundKey }),
  );
  expect(
    await one(
      store.env.DB,
      "SELECT amount FROM refunds WHERE return_id=?",
      returned.id,
    ),
  ).toEqual({ amount: 2500 });
  expect((await ok("/admin/cash/current")).current).toMatchObject({
    id: next.id,
    current_expected: 10000,
  });
  expect((await ok("/admin/products"))[0].on_hand).toBe(5);
});
