import { it, expect, vi, afterEach } from "vitest";
import { command, acknowledgeIntent, setCommandActor } from "../src/client/core/api";
const values = new Map<string, string>();
afterEach(() => {
  vi.unstubAllGlobals();
  values.clear();
  setCommandActor(null);
});
it("isolates pending POS results across cashier changes without losing retries", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "first-cashier-sale" }), {
        status: 201,
      }),
    )
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ id: "second-cashier-sale" }), {
        status: 201,
      }),
    );
  vi.stubGlobal("fetch", fetcher);
  const body = {
    items: [{ variant_id: "one", quantity: 1, expected_price: 100 }],
    method: "CASH",
    received: 100,
  };
  setCommandActor("first-cashier");
  expect((await command("/pos/checkout", body)).id).toBe("first-cashier-sale");
  setCommandActor("second-cashier");
  expect((await command("/pos/checkout", body)).id).toBe("second-cashier-sale");
  setCommandActor("first-cashier");
  expect((await command("/pos/checkout", body)).id).toBe("first-cashier-sale");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("retains a persisted checkout result until the UI acknowledges durable recovery", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(
        JSON.stringify({ id: "persisted-sale", code: "MS-test", total: 100 }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );
  vi.stubGlobal("fetch", fetcher);
  const body = {
    items: [{ variant_id: "one", quantity: 1, expected_price: 100 }],
    method: "CASH",
    received: 100,
  };
  const first = await command("/pos/checkout", body);
  const replay = await command("/pos/checkout", body);
  expect(replay).toEqual(first);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(values.size).toBe(2);
  await acknowledgeIntent("/pos/checkout", body);
  expect(values.size).toBe(0);
  fetcher.mockResolvedValue(
    new Response(JSON.stringify({ id: "new-sale", total: 100 }), {
      status: 201,
      headers: { "Content-Type": "application/json" },
    }),
  );
  expect((await command("/pos/checkout", body)).id).toBe("new-sale");
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("retains the same idempotency key after an interrupted request", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("Network interrupted"))
    .mockResolvedValue(
      new Response(JSON.stringify({ id: "one-order" }), {
        status: 201,
        headers: { "Content-Type": "application/json" },
      }),
    );
  vi.stubGlobal("fetch", fetcher);
  const body = {
    items: [{ variant_id: "one", quantity: 1, expected_price: 100 }],
  };
  await expect(command("/public/orders", body)).rejects.toThrow();
  await command("/public/orders", body);
  expect(fetcher.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
    fetcher.mock.calls[1][1].headers["Idempotency-Key"],
  );
});
it("rejects financial writes offline without sending a request", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  await expect(command("/pos/checkout", {})).rejects.toThrow(
    "Se requiere conexión",
  );
  expect(fetcher).not.toHaveBeenCalled();
});
it("migrates a legacy POS key but verifies its unowned cached result with the server", async () => {
  vi.stubGlobal("navigator", { onLine: true });
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  });
  const body = {
    items: [{ variant_id: "one", quantity: 1, expected_price: 100 }],
    method: "CASH",
    received: 100,
  };
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode("/pos/checkout" + JSON.stringify(body)),
    ),
  );
  const legacy =
    "microstore-intent:" +
    Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("");
  values.set(legacy, "preserved-operation-key");
  values.set(legacy + ":result", JSON.stringify({ id: "unowned-sale" }));
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      new Response(JSON.stringify({ id: "authorized-sale" }), { status: 200 }),
    );
  vi.stubGlobal("fetch", fetcher);
  setCommandActor("cashier");
  expect((await command("/pos/checkout", body)).id).toBe("authorized-sale");
  expect(fetcher.mock.calls[0][1].headers["Idempotency-Key"]).toBe(
    "preserved-operation-key",
  );
  expect(values.has(legacy)).toBe(false);
  expect(values.has(legacy + ":result")).toBe(false);
});
