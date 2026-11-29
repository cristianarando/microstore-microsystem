import { devices, expect, test, type Page, type Route } from "@playwright/test";
import { dialog, monitoredContext, signIn, transition } from "./fixtures";

import { getRecords, origin, prepareBag, prepareCharge, setupRecord } from "./checkout-fixtures";

async function openTracking(shop: Page) {
  await shop.getByRole("link", { name: "Seguimiento", exact: true }).tap();
  const card = shop.locator(".tracking-card");
  await expect(card.locator(".badge")).toHaveText("Por confirmar");
  return card.locator("h1").innerText();
}

async function expectShortage(shop: Page) {
  const card = shop.locator(".tracking-card");
  await card.getByRole("button", { name: "Actualizar estado" }).tap();
  await expect(card).toContainText("Tu pedido sigue sin reserva y sin cobro");
  await expect(card).toContainText("50 ml");
  await expect(card).not.toContainText("30 ml");
  await expect(card.getByRole("link", { name: "Contactar con la tienda" })).toBeVisible();
}

// Both browsers reach the server boundary before either real HTTP request is released.
function releaseTogether() {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  let arrived = 0;
  return async (route: Route) => {
    if (++arrived === 2) release();
    await gate;
    await route.continue();
  };
}

export function registerLastUnit() {
  test("last unit of a variant is allocated once across a phone and a seller register", async ({ page: owner, browser }) => {
    const email = "ultima@turno.test", password = "Turno-ultima-unidad-2026";
    await setupRecord(owner, "team", { name: "Caja última unidad", email, password, role: "SELLER" });
    const staff = await monitoredContext(browser, { baseURL: origin });
    try {
      const login = await staff.newPage();
      await signIn(login, email, password);
      const session = await setupRecord(login, "cash/sessions", { register_name: "Caja última unidad", opening: 0 });
      let sales = 0;
      for (const [index, scenario] of ["Reserva", "Mostrador", "Simultánea", "Cotizada"].entries()) {
        const name = "Tinta " + scenario, sku = "TINTA-" + (index + 1);
        await setupRecord(owner, "products", {
          name, published: true, category_id: null,
          variants: [30, 50].map((size) => ({
            sku: sku + "-" + size, attributes: size + " ml",
            options: [{ name: "Contenido", value: size + " ml" }], price: 2100,
            cost: 900, minimum: 0, initial_stock: size === 50 ? 1 : 3,
          })),
        });
        const phone = await monitoredContext(browser, { ...devices["Pixel 7"], baseURL: origin });
        const shop = await phone.newPage(), seller = await staff.newPage();
        try {
          const [submit, charge] = await Promise.all([prepareBag(shop, name), prepareCharge(seller, sku + "-50")]);
          if (scenario === "Simultánea") {
            const send = releaseTogether();
            await shop.route("**/api/v1/public/orders", send);
            await seller.route("**/api/v1/pos/checkout", send);
            const [request, checkout] = await Promise.all([
              shop.waitForResponse("**/api/v1/public/orders"), seller.waitForResponse("**/api/v1/pos/checkout"),
              submit.tap(), charge.click(),
            ]);
            expect(checkout.status()).toBe(201);
            await expect(dialog(seller, "Venta registrada")).toContainText("Bs 21,00");
            if (request.status() === 201) {
              await openTracking(shop);
              await expectShortage(shop);
            } else {
              expect(request.status()).toBe(409);
              await expect(shop.getByRole("alert")).toContainText("La solicitud no se registró");
              await expect(submit).toBeDisabled();
            }
          } else if (scenario === "Cotizada") {
            await charge.click();
            await expect(dialog(seller, "Venta registrada")).toContainText("Bs 21,00");
            await submit.tap();
            const notice = shop.getByRole("alert");
            await expect(notice).toContainText("50 ml");
            await expect(notice).toContainText("La solicitud no se registró");
            await expect(submit).toBeDisabled();
            await expect(shop.getByRole("link", { name: "Seguimiento", exact: true })).toHaveCount(0);
          } else {
            await submit.tap();
            const code = await openTracking(shop);
            await expect(shop.locator(".tracking-card")).toContainText("cuando la tienda acepta el pedido");
            await owner.goto("/admin/pedidos");
            await owner.getByRole("row").filter({ hasText: code }).getByRole("button", { name: "Ver detalle" }).click();
            if (scenario === "Reserva") {
              await transition(owner, code, "Aceptar y reservar", "Aceptar y reservar stock");
              await charge.click();
              const notice = seller.locator(".pos-cart").getByRole("status");
              await expect(notice).toContainText("50 ml");
              await expect(notice).toContainText("No se registró la venta ni el cobro");
              await expect(seller.locator(".pos-cart").getByRole("button", { name: /^Cobrar/ })).toBeDisabled();
              await seller.locator(".pos-cart").screenshot({ path: "outputs/browser-artifacts/ultima-unidad-caja.png" });
              await shop.getByRole("button", { name: "Actualizar estado" }).tap();
              await expect(shop.locator(".tracking-card")).toContainText("La tienda reservó tus productos");
            } else {
              await charge.click();
              await expect(dialog(seller, "Venta registrada")).toContainText("Bs 21,00");
              await dialog(owner, code).getByRole("button", { name: "Aceptar y reservar" }).click();
              const form = dialog(owner, "Aceptar y reservar stock");
              await form.getByRole("button", { name: "Confirmar cambio" }).click();
              await expect(form.getByRole("alert")).toContainText("El pedido sigue por confirmar");
              await expectShortage(shop);
              await shop.screenshot({ path: "outputs/browser-artifacts/ultima-unidad-cliente.png" });
            }
          }
          const reserved = scenario === "Reserva" ? 1 : 0;
          if (!reserved) await dialog(seller, "Venta registrada").getByRole("button", { name: "Nueva venta" }).click();
          sales += 1 - reserved;
          const [stock, ledger, movements, till] = await Promise.all([
            getRecords(owner, "products"), getRecords(owner, "inventory/movements"),
            getRecords(owner, "cash/movements"), getRecords(login, "cash/current"),
          ]);
          const findSku = (size: number) => stock.find((v: {sku:string}) => v.sku === sku + "-" + size);
          expect(findSku(50)).toMatchObject({ on_hand: reserved, reserved, available: 0 });
          expect(findSku(30)).toMatchObject({ on_hand: 3, reserved: 0, available: 3 });
          expect(ledger.filter((m: {sku:string}) => m.sku === sku + "-50").map((m: {type:string}) => m.type).sort())
            .toEqual(["INITIAL", reserved ? "RESERVE" : "SALE_OUT"]);
          const cash = movements.filter((m: {session_id:string}) => m.session_id === session.id);
          expect(cash.map((m: {amount:number}) => m.amount)).toEqual(Array(sales).fill(2100));
          expect(till.current.current_expected).toBe(sales * 2100);
        } finally {
          await phone.close();
          await seller.close();
        }
      }
    } finally {
      await staff.close();
    }
  });
}
