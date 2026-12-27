import { afterEach, expect, it, vi } from "vitest";
import {
  clearReceipts,
  loadConfirmation,
} from "../src/client/features/checkout/recent-confirmation";

const key = "microstore-last-order";
function mockStorage(initial: Record<string, string>) {
  const storage = Object.assign(
    Object.create({
      getItem(k: string) {
        return initial[k] ?? null;
      },
      removeItem(k: string) {
        delete initial[k];
      },
    }),
    initial,
  );
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", storage);
  return initial;
}
afterEach(() => vi.unstubAllGlobals());

it("discards expired and unbounded confirmations without touching pending work", () => {
  for (const data of [
    { code: "legacy" },
    { value: { code: "old" }, expires: Date.now() - 1 },
  ]) {
    const items = mockStorage({
      [key]: JSON.stringify(data),
      draft: "preserve",
    });
    expect(loadConfirmation(key)).toBeNull();
    expect(items).toEqual({ draft: "preserve" });
  }
});
it("hides completed receipts on shared devices even before their normal deadline", () => {
  const items = mockStorage({
    [key]: JSON.stringify({
      value: { code: "receipt" },
      expires: Date.now() + 3600000,
    }),
  });
  expect(loadConfirmation(key)?.value).toEqual({ code: "receipt" });
  items["microstore-shared-device"] = "1";
  expect(loadConfirmation(key)).toBeNull();
  expect(items[key]).toBeUndefined();
});
it("clears register receipts for all branch scopes on sign-out", () => {
  const items = mockStorage({
    "microstore-receipt:actor": "a",
    "microstore-receipt:actor:branch": "b",
    "microstore-last-receipt": "legacy",
    [key]: "shop",
  });
  clearReceipts();
  expect(items).toEqual({ [key]: "shop" });
});
