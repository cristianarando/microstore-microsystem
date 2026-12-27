import { afterAll, beforeAll, expect, it } from "vitest";
import { hash } from "../src/server/core/db";
import { testStore, type TestStore } from "./helpers/store";

type Actor = "OWNER" | "ADMIN" | "SELLER" | "INVENTORY" | "ANONYMOUS";
const roles: Actor[] = ["OWNER", "ADMIN", "SELLER", "INVENTORY", "ANONYMOUS"];
const staff = roles.filter((role) => role !== "ANONYMOUS");
const finance: Actor[] = ["OWNER", "ADMIN"];
const sales: Actor[] = [...finance, "SELLER"];
const stock: Actor[] = [...finance, "INVENTORY"];
const owner: Actor[] = ["OWNER"];
const reads: [string, Actor[]][] = [
  ["products", staff],
  ["categories", staff],
  ["cash/current", sales],
  ["customers/example/orders", sales],
  ["orders/recent", sales],
  ["orders/counts", sales],
  ["orders", sales],
  ["cash/sessions", sales],
  ["cash/movements", sales],
  ["customers", sales],
  ["inventory/movements", stock],
  ["inventory/cost-reviews", owner],
  ["suppliers", stock],
  ["purchases", stock],
  ["expenses", finance],
  ["reports", finance],
  ["team", finance],
  ["config", finance],
  ["delivery-zones", finance],
  ["audit", owner],
  ["integrity", owner],
  ["backups", owner],
];
const writes: [string, string, Actor[]][] = [
  ["POST", "team", owner],
  ["PATCH", "config", owner],
  ["DELETE", "config/images/logo", owner],
  ["PATCH", "delivery-zones/example", owner],
  ["DELETE", "delivery-zones/example", owner],
  ["POST", "products", finance],
  ["POST", "products/example/unarchive", finance],
  ["POST", "expenses", finance],
  ["POST", "orders/example/returns", finance],
  ["POST", "inventory/adjustments", stock],
  ["POST", "inventory/cost-reviews", owner],
  ["PATCH", "categories/example", stock],
  ["DELETE", "categories/example", stock],
  ["POST", "purchases", stock],
  ["POST", "cash/movements", sales],
  ["POST", "orders/example/payments", sales],
];
let store: TestStore;
async function call(
  actor: Actor,
  path: string,
  method = "GET",
  body?: unknown,
  key: string = crypto.randomUUID(),
) {
  return store.fetch(
    new Request("http://localhost/api/v1/admin/" + path, {
      method,
      headers: {
        Origin: "http://localhost",
        Cookie: actor === "ANONYMOUS" ? "" : "microstore_session=" + actor,
        "Content-Type": "application/json",
        "Idempotency-Key": key,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}
beforeAll(async () => {
  store = await testStore();
  const db = store.env.DB;
  await db
    .prepare("INSERT INTO store_config(id,name) VALUES(1,'Role tests')")
    .run();
  for (const role of staff) {
    await db
      .prepare("INSERT INTO users VALUES(?,?,?,'unused',?,1,?)")
      .bind(role, role, role + "@example.org", role, new Date().toISOString())
      .run();
    await db
      .prepare(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)",
      )
      .bind(
        await hash(role),
        role,
        new Date(Date.now() + 3600000).toISOString(),
      )
      .run();
  }
});
afterAll(async () => {
  await store?.close();
});
it.each(roles)(
  "applies the read and write policy to %s at the API",
  async (actor) => {
    const denied = actor === "ANONYMOUS" ? 401 : 403;
    for (const [path, allowed] of reads)
      expect((await call(actor, path)).status, path).toBe(
        allowed.includes(actor) ? 200 : denied,
      );
    for (const [method, path, allowed] of writes) {
      if (!allowed.includes(actor))
        expect(
          (await call(actor, path, method, {})).status,
          method + " " + path,
        ).toBe(denied);
    }
  },
);
it("keeps repeated manual cash entries attached to the originating cashier and shift", async () => {
  const key = crypto.randomUUID();
  const sessions = [];
  for (const actor of ["OWNER", "SELLER"] as const) {
    const start = await call(actor, "cash/sessions", "POST", {
      register_name: actor,
      opening: 10000,
    });
    expect(start.status).toBe(200);
    const { id } = await start.json();
    const body = { session_id: id, amount: 1000, reason: "Ingreso manual" };
    const response = await call(actor, "cash/movements", "POST", body, key);
    expect(response.status).toBe(200);
    const original = await response.json();
    const replay = await call(actor, "cash/movements", "POST", body, key);
    expect(await replay.json()).toEqual(original);
    sessions.push(id);
  }
  const list = await (await call("SELLER", "cash/sessions")).json();
  expect(list.map((row: { id: string }) => row.id)).toEqual([sessions[1]]);
  const closeOther = await call(
    "SELLER",
    "cash/sessions/" + sessions[0] + "/close",
    "POST",
    { counted: 11000, reason: "Cierre" },
  );
  expect(closeOther.status).toBe(403);
  const closePath = "cash/sessions/" + sessions[1] + "/close";
  const stale = await call("OWNER", closePath, "POST", {
    counted: 10000, reason: "Arqueo", expected_balance: 10000,
  });
  expect(stale.status).toBe(409);
  expect((await stale.json()).code).toBe("CASH_BALANCE_CHANGED");
  expect((await (await call("SELLER", "cash/current")).json()).current.id).toBe(sessions[1]);
  const reconciled = await call("OWNER", closePath, "POST", {
    counted: 11000, reason: "Arqueo actualizado", expected_balance: 11000,
  });
  expect(reconciled.status).toBe(200);
  expect((await (await call("SELLER", "cash/current")).json()).current).toBeNull();
  const all = await (await call("OWNER", "cash/sessions")).json();
  expect(
    all.map((row: { current_expected: number }) => row.current_expected),
  ).toEqual([11000, 11000]);
});
