import { join } from "node:path";
import { tmpdir } from "node:os";
import { beginBackup, createBackup } from "../src/server/modules/operations";
import { runDailyTasks } from "../src/server";
import { api } from "../src/client/core/api";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { testStore, type TestStore } from "./helpers/store";
import { one, rows, sql } from "../src/server/core/db";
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

const newBranch = async () =>
  (await ok("/admin/branches", { ...contact, name: "Sur" })).id;
async function sendUnits(
  variant_id: string,
  destination: string,
  quantity = 1,
) {
  const { id } = await ok("/admin/transfers", {
    variant_id,
    destination,
    quantity,
  });
  await ok("/admin/transfers/" + id + "/receive", {}, { branch: destination });
}

it("consecutive transfers at identical cost keep whole cents", async () => {
  const branch = await newBranch(),
    v = await product("COSTO", 8);
  await sendUnits(v.variant_id, branch, 2);
  await sendUnits(v.variant_id, branch, 2);
  const db = store.env.DB;
  const inventory = await one(
    db,
    "SELECT avg_cost,typeof(avg_cost) AS storage,on_hand FROM inventory WHERE branch_id=?",
    branch,
  );
  await open({ branch });
  const receipt = await ok("/pos/checkout", sale([v]), { branch });
  const line = await one(
    db,
    "SELECT unit_cost FROM order_items WHERE order_id=?",
    receipt.id,
  );
  const report = await ok("/admin/reports", undefined, { branch });
  const exported = mapCsv(
    openCsv(
      await ok("/admin/exports/products?format=csv", undefined, { branch }),
    ),
    "create",
  );
  const check = await integrity(db);

  expect(check.ok).toBe(true);
  expect(exported.errors).toEqual([]);
  expect(inventory!.storage).toBe("integer");
  expect([inventory!.avg_cost, line!.unit_cost, report.cogs]).toEqual([
    1000, 1000, 1000,
  ]);
});

it("a drawer can close exactly at its accepted balance", async () => {
  const { id } = await ok("/admin/cash/sessions", {
    opening: 60000000,
    register_name: "Arqueo",
  });
  await ok("/admin/cash/movements", {
    amount: 50000000,
    reason: "Depósito",
    session_id: id,
  });
  const { current } = await ok("/admin/cash/current");
  const close = await request("/admin/cash/sessions/" + id + "/close", {
    counted: current.current_expected,
  });

  expect(current.current_expected).toBe(110000000);
  expect(close.response.ok).toBe(true);
});

it("reconciliation of a test dataset flags a closed drawer missing its count", async () => {
  const { id } = await open();
  // Simulate an incomplete legacy record on the disposable fixture only.
  await sql(
    store.env.DB,
    "UPDATE cash_sessions SET closed_at=?,expected=opening,counted=NULL,difference=NULL WHERE id=?",
    new Date().toISOString(),
    id,
  ).run();
  const check = await integrity(store.env.DB);

  expect(check.cash_errors).toBe(1);
});

it("an item can be sold in exactly one of two concurrent checkouts for the last unit", async () => {
  const v = await product("ULTIMO", 1);
  await open();
  const replies = await Promise.all([
    request("/pos/checkout", sale([v])),
    request("/pos/checkout", sale([v])),
  ]);
  const check = await integrity(store.env.DB);
  const codes = replies.map((r) => r.response.status).sort();
  const count = (await one(store.env.DB, "SELECT count(*) AS n FROM orders"))!
    .n;

  expect(codes).toEqual([201, 409]);
  expect(count).toBe(1);
  expect(check.ok).toBe(true);
});

it("equal-cost transfers keep valuation unchanged over 100 receipts", async () => {
  const branch = await newBranch(),
    v = await product("SERIE", 105);
  for (let n = 0; n < 100; n++) await sendUnits(v.variant_id, branch, 1);
  const result = await one(
    store.env.DB,
    "SELECT on_hand,avg_cost,avg_cost*on_hand AS valuation FROM inventory WHERE branch_id=?",
    branch,
  );

  expect(result!.valuation).toBe(100000);
});
it("reports legacy fractional costs without losing the ability to preserve the evidence", async () => {
  await product("OLD", 4);
  await sql(store.env.DB, "UPDATE inventory SET avg_cost=1000.5").run();
  expect(await integrity(store.env.DB)).toMatchObject({
    ok: false,
    recoverable: true,
    cost_errors: 1,
  });
});

it.each([1600, 2500, 3300])(
  "tracking separates credit from money paid back for a replacement at %i",
  async (price) => {
    const first = await product("ORIGINAL", 4),
      second = await product("CAMBIO", 3, price);
    await open();
    const o = await ok("/public/orders", pickup([first]));
    const path = "/admin/orders/" + o.id;
    await ok(path + "/transition", { status: "CONFIRMED", version: 1 });
    await ok(path + "/payments", { method: "CASH", verified: true });
    await ok(path + "/transition", { status: "READY", version: 2 });
    await ok(path + "/transition", { status: "FULFILLED", version: 3 });
    const line = (await ok(path)).items[0];
    const ret = await ok(path + "/returns", {
      item_id: line.id,
      quantity: 1,
      restock: true,
      reason: "Cambio del producto",
      exchange: {
        variant_id: second.variant_id,
        expected_price: price,
        expected_difference: price - 2500,
        method: "CASH",
        verified: true,
      },
    });
    const tracking = await ok(
      "/public/track/" + o.tracking_url.split("/").pop(),
    );
    const replacement = (await ok("/admin/orders")).find(
      (x: any) => x.id === ret.replacement_id,
    );
    const detail = await ok("/admin/orders/" + ret.replacement_id);
    const money = (await one(
      store.env.DB,
      "SELECT COALESCE(SUM(amount),0) AS actual FROM refunds",
    ))!.actual;

    const credit = Math.min(2500, price);
    const refund = 2500 - credit;
    expect(money).toBe(refund);
    expect(detail.exchange.credit).toBe(credit);
    expect(replacement.applied_credit).toBe(credit);
    expect(tracking).toMatchObject({
      refunded_amount: refund,
      exchange_credit: credit,
    });
    const { current } = await ok("/admin/cash/current");
    expect(current.current_expected).toBe(10000 + price);
    expect(
      (await one(
        store.env.DB,
        "SELECT COALESCE(SUM(amount),0) AS actual FROM payments WHERE order_id=?",
        ret.replacement_id,
      ))!.actual,
    ).toBe(price - credit);
  },
);

it("archived variants have consistent confirmation rules with and without counts", async () => {
  const statuses: number[] = [];
  for (const counted of [true, false]) {
    const v = await product(counted ? "STOCK" : "LIBRE", 3);
    if (!counted)
      await ok("/admin/products/" + v.id + "/counting", { counted: false });
    const o = await ok("/public/orders", pickup([v]));
    await ok("/admin/products/" + v.id + "/archive", {});
    const result = await request("/admin/orders/" + o.id + "/transition", {
      version: 1,
      status: "CONFIRMED",
    });
    statuses.push(result.response.status);
  }

  expect(statuses).toEqual([409, 409]);
});

it("commitments cannot outlive the configured confirmation window", async () => {
  const v = await product("HORA", 2);
  const order = await ok("/public/orders", pickup([v]));
  const db = store.env.DB;
  await sql(db, "UPDATE store_config SET pending_expiry_hours=1").run();
  await sql(
    db,
    "UPDATE orders SET created_at=? WHERE id=?",
    new Date(Date.now() - 2 * 3600000).toISOString(),
    order.id,
  ).run();
  const confirm = await request("/admin/orders/" + order.id + "/transition", {
    status: "CONFIRMED",
    version: 1,
  });

  expect(confirm.response.ok).toBe(false);
});

it("a pickup quote cannot move silently to another location", async () => {
  const v = await product("RETIRO", 8),
    branch = await newBranch();
  const patch = { method: "PATCH" };
  await sendUnits(v.variant_id, branch, 2);
  await ok(
    "/admin/branches/" + branch,
    { name: "Sur", ...contact, pickup_enabled: false },
    patch,
  );
  const quoted = await ok("/public/quote", {
    items: [v],
    delivery_type: "PICKUP",
  });
  await ok(
    "/admin/branches/" + branch,
    { name: "Sur", ...contact, pickup_enabled: true },
    patch,
  );
  await ok(
    "/admin/branches/principal",
    { name: "Centro", ...contact, pickup_enabled: false },
    patch,
  );
  const result = await request("/public/orders", {
    ...pickup([v]),
    expected_fee: quoted.delivery_fee,
  });
  expect(quoted.branch_id).toBe("principal");
  const pinned = await request("/public/orders", {
    ...pickup([v], quoted.branch_id),
    expected_fee: quoted.delivery_fee,
  });
  expect(pinned.response.status).toBe(422);
  const moved = result.response.ok
    ? (await one(
        store.env.DB,
        "SELECT branch_id FROM orders WHERE id=?",
        result.data.id,
      ))!.branch_id === branch
    : false;

  expect(moved).toBe(false);
});

it("accepts all seven nonempty tender combinations and preserves a pending request if configuration is rejected", async () => {
  const variant = await product("MEDIOS", 10);
  await open();
  const pending = await ok("/public/orders", pickup([variant]));
  for (let mask = 0; mask < 8; mask++) {
    const config = await ok("/admin/config");
    const save = await request(
      "/admin/config",
      {
        name: config.name,
        whatsapp: contact.whatsapp,
        address: contact.address,
        hours: contact.hours,
        privacy: config.privacy,
        terms: config.terms,
        primary_color: config.primary_color,
        version: config.version,
        orders_enabled: true,
        catalog_enabled: true,
        pos_enabled: true,
        payment_cash: !!(mask & 1),
        payment_qr: !!(mask & 2),
        payment_transfer: !!(mask & 4),
      },
      { method: "PATCH" },
    );
    if (mask === 0) {
      expect(save.response.status).toBe(422);
      expect(save.data.code).toBe("PAYMENT_REQUIRED");
      expect((await ok("/admin/config")).version).toBe(config.version);
      expect((await ok("/admin/orders/" + pending.id)).status).toBe(
        "PENDING_CONFIRMATION",
      );
      continue;
    }
    expect(save.response.status).toBe(200);
    const order =
      mask === 1 ? pending : await ok("/public/orders", pickup([variant]));
    const path = "/admin/orders/" + order.id;
    await ok(path + "/transition", { status: "CONFIRMED", version: 1 });
    const method = mask & 1 ? "CASH" : mask & 2 ? "BANK_QR" : "BANK_TRANSFER";
    await ok(path + "/payments", {
      method,
      verified: true,
      reference: "Ref" + mask,
    });
  }
  expect(
    (await one(store.env.DB, "SELECT count(*) AS n FROM payments"))!.n,
  ).toBe(7);
  expect((await integrity(store.env.DB)).ok).toBe(true);
});

it("replaying the same employee creation returns its original result", async () => {
  const params = {
    name: "Replica",
    email: "example@example.org",
    password,
    role: "SELLER",
  };
  const options = { key: crypto.randomUUID() };
  const target = await ok("/admin/team", params, options);
  const replay = await request("/admin/team", params, options);

  expect(replay.data.id === target.id).toBe(true);
});

it("updating a missing delivery zone reports that the change did not apply", async () => {
  const z = await ok("/admin/delivery-zones", { name: "Norte", fee: 1000 });
  await ok("/admin/delivery-zones/" + z.id, {}, { method: "DELETE" });
  const toggle = await request("/admin/delivery-zones/" + z.id + "/toggle", {
    active: true,
  });

  expect([404, 409]).toContain(toggle.response.status);
});

it("suppliers used by another location are marked as having history", async () => {
  const branch = await newBranch(),
    v = await product("COMPRA", 1);
  const s = await ok("/admin/suppliers", { name: "Regional", phone: "" });
  await ok(
    "/admin/purchases",
    {
      supplier_id: s.id,
      items: [{ variant_id: v.variant_id, quantity: 2, cost: 500 }],
    },
    { branch },
  );
  const before = (await ok("/admin/suppliers"))[0];
  const result = await request(
    "/admin/suppliers/" + s.id,
    {},
    { method: "DELETE" },
  );

  expect(before).toMatchObject({ purchase_count: 0, has_history: 1 });
  expect(result.data.code).toBe("SUPPLIER_HAS_PURCHASES");
});

it("pending counts stay actionable after 200 subsequent counts", async () => {
  const a = await product("PENDIENTE", 5),
    b = await product("ROTACION", 2);
  const original = await ok("/admin/stock-counts", {
    variant_id: a.variant_id,
  });
  const db = store.env.DB;
  const actor = (await one(db, "SELECT id FROM users LIMIT 1"))!.id;
  // The additional records only stand in for later, completed counts.
  await db.batch(
    Array.from({ length: 200 }, (_, i) =>
      sql(
        db,
        "INSERT INTO stock_counts VALUES(?,'principal',?,2,2,?,?,?)",
        "done" + i,
        b.variant_id,
        actor,
        "2099-01-01",
        "2099-01-01",
      ),
    ),
  );
  const pending = await ok("/admin/stock-counts");
  const change = await request("/admin/products/" + a.id + "/counting", {
    counted: false,
  });

  expect(change.data.code).toBe("COUNTING_PENDING");
  expect(pending.some((c: any) => c.id === original.id)).toBe(true);
});

it("disabling a branch cannot strand a pending count", async () => {
  const branch = await newBranch();
  const v = await product("FISICO", 3, 2500, branch);
  const { id } = await ok(
    "/admin/stock-counts",
    { variant_id: v.variant_id },
    { branch },
  );
  const close = await request(
    "/admin/branches/" + branch,
    { ...contact, name: "Sur", active: false },
    { method: "PATCH" },
  );
  expect(close.data.code).toBe("BRANCH_BUSY");
  await ok("/admin/stock-counts/" + id + "/apply", { quantity: 3 }, { branch });
  expect(close.response.status).toBe(409);
});
it("shows held work to the owner and allows cancellation only in its branch", async () => {
  const b = await newBranch(),
    v = await product("HOLD", 2);
  const { id } = await ok("/pos/held", { name: "Ana", items: [v] });
  expect((await ok("/admin/branches"))[0].pending).toContain(
    "tickets en espera (1)",
  );
  const path = "/pos/held/" + id;
  expect(
    (await request(path, {}, { method: "DELETE", branch: b })).response.status,
  ).toBe(409);
  await ok(path, {}, { method: "DELETE" });
  expect(await ok("/pos/held")).toEqual([]);
});

it("auto paging returns all 5101 records or explicitly signals truncation", async () => {
  let calls = 0;
  vi.stubGlobal("location", { origin });
  vi.stubGlobal("fetch", async () => {
    calls++;
    return Response.json(
      Array.from(
        { length: calls === 52 ? 1 : 100 },
        (_, i) => (calls - 1) * 100 + i,
      ),
      {
        headers: calls === 52 ? {} : { "X-Next-Cursor": "next" + calls },
      },
    );
  });
  try {
    const all = await api<number[]>("/admin/products");

    expect(all.length).toBe(5101);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("the initial HTML only links offered products", async () => {
  const v = await product("OCULTO", 3);
  await ok(
    "/admin/inventory/" + v.variant_id + "/availability",
    { offered: false, available_today: true },
    { method: "PATCH" },
  );
  const parsed = await ok("/public/selection");
  const html = await (
    await store.fetch(new Request(origin + "/catalogo"))
  ).text();
  const linked = await store.fetch(
    new Request(origin + "/producto/oculto--" + v.id),
  );

  expect(parsed.total).toBe(0);
  expect(linked.status).toBe(404);
  expect(html.includes("oculto--" + v.id)).toBe(false);
});

it("POS product loading includes the oldest of 5101 real SQLite variants", async () => {
  const db = store.env.DB;
  const numbers =
    "WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 5101) ";
  await db.batch([
    sql(
      db,
      numbers +
        "INSERT INTO products(id,name,created_at) SELECT printf('p%05d',n),printf('Artículo %05d',n),'2026-06-01' FROM seq",
    ),
    sql(
      db,
      numbers +
        "INSERT INTO variants(id,product_id,sku,attributes,price) SELECT printf('v%05d',n),printf('p%05d',n),printf('S%05d',n),'Única',2000 FROM seq",
    ),
    sql(db, "INSERT INTO inventory(variant_id) SELECT id FROM variants"),
  ]);
  const count = (await one(db, "SELECT count(*) AS n FROM inventory"))!.n;
  let calls = 0,
    bytes = 0;
  vi.stubGlobal("location", { origin });
  vi.stubGlobal("fetch", async (raw: string | URL) => {
    calls++;
    const res = await store.fetch(
      new Request(new URL(raw, origin), {
        headers: { Origin: origin, Cookie: cookie },
      }),
    );
    const body = await res.arrayBuffer();
    bytes += body.byteLength;
    return new Response(body, { status: res.status, headers: res.headers });
  });
  try {
    const data = await api<Array<{ sku: string }>>("/admin/products");

    expect(data.length).toBe(count);
    expect(calls).toBe(52);
    expect(bytes).toBeGreaterThan(0);
    const match = await ok("/admin/products?q=S00001&sellable=1");
    expect(match.map((p: { sku: string }) => p.sku)).toEqual(["S00001"]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("the audit log rejects invalid dates consistently with reports", async () => {
  const audit = await request("/admin/audit?start=2026-02-30");
  const reports = await request("/admin/reports?start=2026-02-30");

  expect(reports.response.status).toBe(422);
  expect(audit.response.status).toBe(422);
});

it("expirations by the scheduler are not attributed to the online customer", async () => {
  const v = await product("CADUCA", 3);
  const order = await ok("/public/orders", pickup([v]));
  await sql(
    store.env.DB,
    "UPDATE orders SET created_at=? WHERE id=?",
    "2020-01-01T05:00:00.000Z",
    order.id,
  ).run();
  await runDailyTasks(store.env);
  const events = await ok("/admin/audit?actor_id=public");
  const actions = events.map((e: any) => e.action);

  expect(actions).not.toContain("pending-expired");
  const eventsBySystem = await ok("/admin/audit?actor_id=system");
  expect(eventsBySystem[0]).toMatchObject({
    source: "system",
    branch_id: "principal",
    action: "pending-expired",
  });
});

it("consolidated low stock can be attributed to a location", async () => {
  await newBranch();
  await product("BAJO", 0);
  const low = (await ok("/admin/reports?consolidated=1")).low;

  expect(new Set(low.map((x: any) => x.branch_id).filter(Boolean)).size).toBe(
    2,
  );
});

it("suggests surplus from an active branch only for a consolidated owner report", async () => {
  const destination = await newBranch();
  const v = await product("SURPLUS", 4);
  const local = await ok("/admin/reports", undefined, { branch: destination });
  expect(local.low[0].transfer_option).toBeUndefined();
  const report = await ok("/admin/reports?consolidated=1");
  expect(report.low[0]).toMatchObject({
    branch_id: destination,
    transfer_option: { origin: "principal", quantity: 1 },
  });
  await ok("/admin/transfers", {
    variant_id: v.variant_id,
    destination,
    quantity: 1,
  });
  const after = await ok("/admin/reports?consolidated=1");
  expect(after.low[0]).toMatchObject({ suggested: 0, transit: 1 });
  expect(after.low[0].transfer_option).toBeUndefined();
  expect(await ok("/admin/products?variant_id=" + v.variant_id)).toHaveLength(
    1,
  );
});

it("low stock list identifies an available next page for 101 products", async () => {
  const payload = {
    rows: Array.from({ length: 101 }, (_, i) => ({
      name: "Modelo " + i,
      sku: "BAJO-" + i,
      attributes: "Única",
      price: 50,
      cost: 30,
      initial_stock: 0,
      minimum: 2,
    })),
  };
  await ok("/admin/imports/products/commit", payload);
  const r = await ok("/admin/reports");

  expect(r.low_count).toBe(101);
  expect(r.low_cursor).toBeTruthy();
  const more = await ok(
    "/admin/reports?cursor=" + encodeURIComponent(r.low_cursor),
  );
  expect(more.low).toHaveLength(1);
  expect(more.low[0]).toMatchObject({ suggested: 3, transit: 0, ordered: 0 });
});

it("a payment date index survives the mixed payment migration", async () => {
  const indexes = await rows(store.env.DB, "PRAGMA index_list(payments)");
  const plan = await rows(
    store.env.DB,
    "EXPLAIN QUERY PLAN SELECT method,SUM(amount) FROM branch_payments WHERE confirmed_at>=? AND confirmed_at<? GROUP BY method",
    "2026-01-01",
    "2026-01-02",
  );

  expect(plan.length).toBeGreaterThan(0);
  expect(indexes.map((i) => i.name)).toContain("payments_date");
});

it("both CSV formats preserve a legitimate SKU beginning with a dash", async () => {
  await product("-A-01", 1);
  const saved = [];
  for (const resource of ["catalog", "products"]) {
    const csv = await ok("/admin/exports/" + resource + "?format=csv");
    saved.push(mapCsv(openCsv(csv), "create").rows[0]?.sku);
  }

  expect(saved).toEqual(["-A-01", "-A-01"]);
});

it("an installation-wide export should agree with a consolidated report", async () => {
  const branch = await newBranch();
  const v = await product("OTRA", 3, 2500, branch);
  await open({ branch });
  await ok("/pos/checkout", sale([v]), { branch });
  const report = await ok("/admin/reports?consolidated=1");
  const downloaded = await ok("/admin/exports/orders?branch=principal");
  const local = await ok("/admin/exports/orders?branch=" + branch);

  const all = await ok("/admin/exports/orders?consolidated=1");
  expect(downloaded).toHaveLength(0);
  expect(local).toHaveLength(1);
  expect(all).toHaveLength(report.count);
  expect(all[0].branch_id).toBe(branch);
  for (const resource of [
    "orders",
    "payments",
    "returns",
    "refunds",
    "expenses",
  ]) {
    const summary = await ok(
      "/admin/exports/" +
        resource +
        "?consolidated=1&format=report&start=" +
        report.start +
        "&end=" +
        report.end,
    );
    const hasSale = ["orders", "payments"].includes(resource);
    expect(summary.rows.length).toBe(hasSale ? 1 : 0);
    expect(summary.summary).toEqual({
      count: summary.rows.length,
      cents: hasSale ? "2500" : "0",
      by_branch: hasSale
        ? [{ branch_id: branch, count: 1, cents: "2500" }]
        : [],
    });
    expect(summary.metadata).toMatchObject({
      scope: "all",
      start: report.start,
      end: report.end,
      version: 2,
    });
  }
  expect(
    (
      await request(
        "/admin/exports/payments?format=report&start=2026-02-30&end=2026-03-01",
      )
    ).response.status,
  ).toBe(422);
  expect(await ok("/admin/exports/products?consolidated=1")).toHaveLength(2);
});

it("a recent manual backup does not skip the next daily recovery point", async () => {
  const db = store.env.DB;
  store.env.BACKUP_SECRET = crypto.randomUUID();
  const manual = await beginBackup(store.env);
  await createBackup(store.env, manual);
  const then = new Date(Date.now() - 19 * 3600000).toISOString();
  await sql(
    db,
    "UPDATE backup_runs SET created_at=?,completed_at=? WHERE id=?",
    then,
    then,
    manual,
  ).run();
  await runDailyTasks(store.env, "startup");
  expect(
    await rows(db, "SELECT id FROM backup_runs WHERE status='COMPLETED'"),
  ).toHaveLength(1);
  await runDailyTasks(store.env);
  const count = (
    await rows(db, "SELECT id FROM backup_runs WHERE status='COMPLETED'")
  ).length;

  expect(count).toBe(2);
});

it("a missing external destination is surfaced to the caller and operator", async () => {
  store.env.BACKUP_SECRET = crypto.randomUUID();
  store.env.EXTERNAL_BACKUP_DIR = join(tmpdir(), crypto.randomUUID());
  const status = await createBackup(store.env, await beginBackup(store.env));
  const summary = await ok("/admin/backups");

  expect(summary.external.last.status).toBe("FAILED");
  expect(status).toMatchObject({ external: "FAILED" });
});

it("HTML framing and API no-store policies are active", async () => {
  const doc = await store.fetch(new Request(origin + "/admin"));
  const csp = doc.headers.get("Content-Security-Policy") ?? "";
  const apiStatus = await store.fetch(new Request(origin + "/api/v1/health"));

  expect(doc.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
  const privatePage = await store.fetch(
    new Request(origin + "/pedido/ejemplo"),
  );
  expect(privatePage.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(privatePage.headers.get("Cache-Control")).toBe("no-store");
  expect(csp).toContain("frame-ancestors 'self'");
  expect(apiStatus.headers.get("Cache-Control")).toBe("no-store");
});

it("reconciles legacy costs exactly once and keeps the original commercial evidence", async () => {
  const db = store.env.DB;
  const v = await product("ANTIGUO", 6);
  const branch = await newBranch();
  await open();
  const order = await ok("/pos/checkout", sale([v]));
  const transfer = await ok("/admin/transfers", {
    variant_id: v.variant_id,
    quantity: 1,
    destination: branch,
  });
  await sql(
    db,
    "UPDATE inventory SET avg_cost=1000.5 WHERE branch_id='principal'",
  ).run();
  await sql(db, "UPDATE order_items SET unit_cost=1000.5").run();
  await sql(db, "UPDATE transfers SET unit_cost=1000.5").run();
  expect((await request("/pos/checkout", sale([v]))).response.status).toBe(409);
  const receive = "/admin/transfers/" + transfer.id + "/receive";
  expect((await request(receive, {}, { branch })).response.status).toBe(409);
  expect((await integrity(db)).cost_errors).toBe(3);
  expect((await ok("/admin/reports")).unknown_cost).toBe(1);
  const path = "/admin/inventory/cost-reviews";
  for (const location of ["principal", branch]) {
    const pending = await ok(path, undefined, { branch: location });
    expect(pending).toHaveLength(location === branch ? 1 : 2);
    for (const row of pending) {
      const body = {
        id: row.id,
        quantity: row.quantity,
        expected: row.original,
        cost: 1000,
        reason: "Factura verificada 150",
      };
      const opts = { branch: location, key: crypto.randomUUID() };
      expect(
        (
          await request(
            path,
            { ...body, quantity: row.quantity + 1 },
            { branch: location },
          )
        ).response.status,
      ).toBe(409);
      const result = await ok(path, body, opts);
      expect(await ok(path, body, opts)).toEqual(result);
      expect(
        (await request(path, body, { branch: location })).response.status,
      ).toBe(409);
    }
    expect(await ok(path, undefined, { branch: location })).toEqual([]);
  }
  await ok(receive, {}, { branch });
  expect((await ok("/admin/reports")).cogs).toBe(1000);
  const line = (await ok("/admin/orders/" + order.id)).items[0];
  expect(line.unit_cost).toBe(1000.5);
  await ok("/admin/orders/" + order.id + "/returns", {
    item_id: line.id,
    quantity: 1,
    restock: true,
    reason: "Artículo en buen estado",
  });
  expect((await ok("/admin/reports")).returned_cogs).toBe(1000);
  expect((await one(db, "SELECT unit_cost FROM transfers"))!.unit_cost).toBe(
    1000.5,
  );
  expect(
    (await one(
      db,
      "SELECT count(*) AS n FROM inventory_movements WHERE type LIKE 'COST_%' AND delta=0 AND reserve_delta=0",
    ))!.n,
  ).toBe(3);
  expect((await integrity(db)).ok).toBe(true);
});

it("reconciles each register independently and opens only operations in the selected branch", async () => {
  const branch = await newBranch(),
    v = await product("TURNO", 3);
  const drawer = await open();
  const saleId = (await ok("/pos/checkout", sale([v]))).id;
  const orderId = (await ok("/public/orders", pickup([v], "principal"))).id;
  await ok("/admin/orders/" + orderId + "/transition", {
    status: "CONFIRMED",
    version: 1,
  });
  const endpoint = "/admin/reports?view=reconciliation";
  const shifts = await ok("/admin/reports?view=shifts");
  expect(shifts[0]).toMatchObject({ id: drawer.id, ledger: 12500 });
  const sessionPath = endpoint + "&session=" + drawer.id;
  expect(await ok(sessionPath)).toMatchObject([
    { id: saleId, collected: 2500, sale_difference: 0, refund_difference: 0 },
  ]);
  const orders = await ok(endpoint);
  expect(orders).toHaveLength(2);
  expect(orders.find((r: any) => r.id === orderId)).toMatchObject({
    reserved: 1,
    sale_difference: null,
  });
  expect(await ok(sessionPath, undefined, { branch })).toEqual([]);
  expect((await request(endpoint + "&consolidated=1")).response.status).toBe(
    422,
  );
});

it("probes a retained checkout without creating another sale or disclosing it across branches", async () => {
  const v = await product("RECOVER", 3);
  const branch = await newBranch();
  await open();
  const body = sale([v]),
    key = crypto.randomUUID();
  const actor = (await ok("/auth/me")).id;
  const probe = async (location = "principal", cashier = actor) =>
    store.fetch(
      new Request(origin + "/api/v1/pos/checkout/status", {
        method: "POST",
        body: JSON.stringify(body),
        headers: {
          Origin: origin,
          Cookie: cookie,
          "Content-Type": "application/json",
          "Idempotency-Key": key,
          "X-Checkout-Actor": cashier,
          "X-Branch-Id": location,
        },
      }),
    );
  expect(await (await probe()).json()).toEqual({ recorded: false });
  expect(await rows(store.env.DB, "SELECT id FROM orders")).toHaveLength(0);
  const result = await ok("/pos/checkout", body, { key });
  expect(await (await probe()).json()).toEqual({
    recorded: true,
    code: result.code,
  });
  expect((await probe(branch)).status).toBe(409);
  expect((await probe("principal", "other")).status).toBe(409);
  expect(await rows(store.env.DB, "SELECT id FROM orders")).toHaveLength(1);
});

it("expires a closed order's public link under the configured policy without changing the order", async () => {
  store.env.TRACKING_RETENTION_DAYS = 90;
  const v = await product("PRIVADO", 2);
  const o = await ok("/public/orders", pickup([v]));
  const path = "/public/track/" + o.tracking_url.split("/").pop();
  const order = "/admin/orders/" + o.id;
  expect((await ok(path)).tracking_expires_at).toBeNull();
  await ok(order + "/transition", {
    status: "CANCELLED",
    version: 1,
    reason: "Cambio de planes",
  });
  const expires = (await ok(path)).tracking_expires_at;
  expect(Date.parse(expires)).toBeGreaterThan(Date.now());
  vi.useFakeTimers({ toFake: ["Date"] });
  try {
    vi.setSystemTime(new Date(expires));
    expect((await request(path)).response.status).toBe(404);
  } finally {
    vi.useRealTimers();
  }
  expect((await ok(order)).status).toBe("CANCELLED");
});

it("searches the extremes of 20,000 SKUs and keeps a multi-page export on one snapshot", async () => {
  const db = store.env.DB;
  const seq =
    "WITH RECURSIVE seq(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM seq WHERE n < 20000) ";
  await db.batch([
    sql(
      db,
      seq +
        "INSERT INTO products(id,name,created_at) SELECT 'p'||n,'Artículo '||n,'2026-06-01' FROM seq",
    ),
    sql(
      db,
      seq +
        "INSERT INTO variants(id,product_id,sku,attributes,price) SELECT 'v'||n,'p'||n,printf('SKU-%05d',n),'Única',2000 FROM seq",
    ),
    sql(db, "INSERT INTO inventory(variant_id) SELECT id FROM variants"),
  ]);
  for (const sku of [
    "SKU-00001",
    "SKU-05099",
    "SKU-05100",
    "SKU-05101",
    "SKU-20000",
  ]) {
    const found = await ok("/admin/products?sellable=1&q=" + sku);
    expect(found.map((row: any) => row.sku)).toEqual([sku]);
  }
  const response = await store.fetch(
    new Request(origin + "/api/v1/admin/exports/products", {
      headers: { Cookie: cookie, Origin: origin },
    }),
  );
  expect(response.headers.get("X-Export-Scope")).toBe("branch");
  const reader = response.body!.getReader();
  const text = new TextDecoder();
  const first = await reader.read();
  expect(text.decode(first.value)).toBe("[");
  await sql(db, "UPDATE variants SET price=9000 WHERE id='v20000'").run();
  let content = "[";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    content += text.decode(value, { stream: true });
  }
  const result = JSON.parse(content + text.decode());
  expect(result).toHaveLength(20000);
  expect(new Set(result.map((item: any) => item.sku)).size).toBe(20000);
  expect(result.at(-1)).toMatchObject({ sku: "SKU-20000", price: 2000 });
  expect((await ok("/admin/products?q=SKU-20000"))[0].price).toBe(9000);
});
