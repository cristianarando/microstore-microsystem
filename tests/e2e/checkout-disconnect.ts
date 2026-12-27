import { devices, expect, test, type Page } from "@playwright/test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { dialog, monitoredContext, signIn } from "./fixtures";
import { getRecords, origin, prepareBag, prepareCharge, setupRecord } from "./checkout-fixtures";

type Channel = "pos" | "web";
const endpoints = { pos: "**/api/v1/pos/checkout", web: "**/api/v1/public/orders" };

// A forwarded request commits to the real store. Only its response is discarded.
async function interrupt(page: Page, channel: Channel, forward: boolean) {
  const captured = { key: "", body: "", code: "" };
  await page.route(endpoints[channel], async route => {
    captured.key = route.request().headers()["idempotency-key"];
    captured.body = route.request().postData()!;
    if (forward) {
      const response = await route.fetch({ maxRetries: 0 });
      expect(response.ok(), await response.text()).toBe(true);
      captured.code = (await response.json()).code;
    }
    await route.abort("connectionreset");
  }, { times: 1 });
  return captured;
}

async function snapshot(owner: Page, sku: string, session: string) {
  const [orders, catalog, ledger, cash] = await Promise.all([
    getRecords(owner, "orders"), getRecords(owner, "products"),
    getRecords(owner, "inventory/movements"), getRecords(owner, "cash/movements"),
  ]);
  const movements = cash.filter((m: { session_id: string }) => m.session_id === session);
  const product = catalog.find((p: { sku: string }) => p.sku === sku);
  return {
    orders: orders.length,
    stock: product.on_hand,
    reserved: product.reserved,
    exits: ledger.filter((m: { sku: string; type: string }) => m.sku === sku && m.type === "SALE_OUT").length,
    receipts: movements.length,
    cash: movements.reduce((sum: number, m: { amount: number }) => sum + m.amount, 0),
  };
}

export function registerCheckoutDisconnect() {
  test("disconnected checkouts recover once after closing the phone tab or restarting the register browser", async ({ page: owner, browser, playwright }, testInfo) => {
    const email = "cortes@turno.test", password = "Caja-sin-red-2026";
    await setupRecord(owner, "team", { name: "Caja de prueba sin red", email, password, role: "SELLER" });
    await setupRecord(owner, "team", { name: "Otro vendedor", email: "otra-caja@turno.test", password, role: "SELLER" });
    const profile = await mkdtemp(join(tmpdir(), "microstore-e2e-register-"));
    const launch = () => playwright.chromium.launchPersistentContext(profile, {
      ...testInfo.project.use.launchOptions, baseURL: origin, headless: true,
    });
    let staff = await launch();
    try {
      let seller = await staff.newPage();
      await signIn(seller, email, password);
      const session = await setupRecord(seller, "cash/sessions", { register_name: "Caja con cortes", opening: 0 });
      for (const channel of ["web", "pos"] as const) {
        for (const forwarded of [false, true]) {
          await test.step(channel + (forwarded ? " lost response" : " never reached server"), async () => {
            const sku = "CORTE-" + channel.toUpperCase() + (forwarded ? "-A" : "-B");
            const name = "Tinta " + sku;
            await setupRecord(owner, "products", {
              name, published: true, category_id: null,
              variants: [30, 50].map(size => ({
                sku: sku + "-" + size, attributes: size + " ml", price: 2100,
                options: [{ name: "Contenido", value: size + " ml" }], cost: 900, minimum: 0, initial_stock: 3,
              })),
            });
            const mobile = await monitoredContext(browser, { baseURL: origin, ...devices["Pixel 7"] });
            let page = channel === "web" ? await mobile.newPage() : seller;
            try {
              const start = channel === "web" ? await prepareBag(page, name) : await prepareCharge(page, sku + "-50");
              const baseline = await snapshot(owner, sku + "-50", session.id);
              const paid = channel === "pos" ? 1 : 0;
              const committed = {
                orders: baseline.orders + 1, stock: 3 - paid, reserved: 0, exits: paid,
                receipts: baseline.receipts + paid, cash: baseline.cash + paid * 2100,
              };
              const first = await interrupt(page, channel, forwarded);
              await start.click();
              const retryButton = () => page.getByRole("button", { name: channel === "web" ? "Verificar pedido" : "Verificar cobro" });
              let retry = retryButton();
              await expect(retry).toBeEnabled();
              await expect(page.getByRole("status").filter({ hasText: "Falta confirmar" })).toBeVisible();
              expect(first.key).toBeTruthy();
              expect(await snapshot(owner, sku + "-50", session.id)).toEqual(forwarded ? committed : baseline);
              await page.context().setOffline(true);
              await expect(retry).toBeDisabled();
              if (channel === "web") {
                await page.close();
                await mobile.setOffline(false);
                page = await mobile.newPage();
                await page.goto("/");
                await page.getByRole("link", { name: "Volver a mi bolsa", exact: true }).tap();
              } else {
                await staff.close();
                staff = await launch();
                seller = await staff.newPage();
                page = seller;
                if (forwarded) {
                  await seller.goto("/pos");
                  await expect(retryButton()).toBeEnabled();
                  await expect(seller.getByRole("status").filter({hasText: "Falta confirmar"})).toContainText(first.code);
                  await staff.clearCookies();
                  const other = await staff.newPage();
                  await signIn(other, "otra-caja@turno.test", password);
                  await expect(other.getByRole("heading", { name: "Punto de venta" })).toBeVisible();
                  await expect(other.getByRole("button", { name: "Verificar cobro" })).toHaveCount(0);
                  await retryButton().click();
                  await expect(seller.getByRole("alert")).toContainText("Cambió el usuario de caja");
                  await other.close();
                  await staff.clearCookies();
                  await signIn(seller, email, password);
                } else await seller.goto("/pos");
              }
              retry = retryButton();
              await expect(retry).toBeEnabled();
              expect(await snapshot(owner, sku + "-50", session.id)).toEqual(forwarded ? committed : baseline);

              const second = await interrupt(page, channel, true);
              await retry.click();
              await expect(page.getByRole("alert").filter({ hasText: /conectar/ })).toBeVisible();
              expect(second.key).toBe(first.key);
              expect(second.body).toBe(first.body);
              if (forwarded) expect(second.code).toBe(first.code);
              expect(await snapshot(owner, sku + "-50", session.id)).toEqual(committed);
              await page.reload();
              await expect(retry).toBeEnabled();
              const [replayed] = await Promise.all([page.waitForResponse(endpoints[channel]), retry.click()]);
              expect(replayed.status()).toBe(200);
              expect(replayed.request().headers()["idempotency-key"]).toBe(first.key);
              expect((await replayed.json()).code).toBe(second.code);
              const success = channel === "web" ? page.locator(".last-order") : dialog(page, "Venta registrada");
              await expect(success).toContainText(second.code);
              if (channel === "web") {
                await success.getByRole("link", { name: "Seguimiento" }).click();
                await expect(page.locator(".tracking-card")).toContainText("Por confirmar");
              } else {
                await staff.close();
                staff = await launch();
                page = seller = await staff.newPage();
                await seller.goto("/pos");
                await expect(dialog(seller, "Venta registrada")).toContainText(second.code);
                await dialog(seller, "Venta registrada").getByRole("button", { name: "Nueva venta" }).click();
                retry = retryButton();
              }
              await page.reload();
              await expect(retry).toHaveCount(0);
              expect(await snapshot(owner, sku + "-50", session.id)).toEqual(committed);
              const order = (await getRecords(owner, "orders")).find((o: { code: string }) => o.code === second.code);
              const detail = await getRecords(owner, "orders/" + order.id);
              expect(detail.items).toHaveLength(1);
              expect(detail.items[0]).toMatchObject({ sku: sku + "-50", quantity: 1 });
              if (paid) expect(detail.payment).toMatchObject({ amount: 2100, method: "CASH" });
              else expect(detail.payment).toBeNull();
              if (!forwarded) {
                // If stock disappeared while disconnected, a previously unsent intent must fail clearly.
                const next = channel === "web" ? await prepareBag(page, name) : await prepareCharge(page, sku + "-50");
                await interrupt(page, channel, false);
                await next.click();
                await expect(retry).toBeEnabled();
                const variant = (await getRecords(owner, "products")).find((v: { sku: string }) => v.sku === sku + "-50");
                await setupRecord(owner, "inventory/adjustments", {
                  variant_id: variant.id, delta: -variant.on_hand, reason: "Conteo durante el corte",
                  expected: { on_hand: variant.on_hand, reserved: 0 },
                });
                await retry.click();
                const message = channel === "web" ? "La solicitud no se registró" : "No se registró la venta ni el cobro";
                await expect(page.getByText(message, { exact: false }).first()).toBeVisible();
                await expect(retry).toHaveCount(0);
                expect(await snapshot(owner, sku + "-50", session.id)).toEqual({ ...committed, stock: 0 });
              }
            } finally {
              await mobile.close();
            }
          });
        }
      }
    } finally {
      await staff.close();
      if (dirname(resolve(profile)) === resolve(tmpdir()))
        await rm(profile, { recursive: true, force: true, maxRetries: 3 });
    }
  });
}
