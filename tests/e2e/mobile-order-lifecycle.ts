import { devices, expect, test, type Page } from "@playwright/test";
import {
  closeDialog,
  dialog,
  errors,
  monitoredContext,
  transition,
} from "./fixtures";

const product = "Bruma de viaje";
const selectedSku = "VIAJE-50";

async function orderFromPhone(shop: Page, quantity: number) {
  await shop.goto("/catalogo?q=Bruma");
  await shop.locator(".market-card").filter({ hasText: product }).tap();
  const variantButton = shop.getByRole("button", { name: "50 ml", exact: true });
  await variantButton.tap();
  await expect(variantButton).toHaveAttribute("aria-pressed", "true");
  const qtyInput = shop.getByRole("spinbutton", { name: "Cantidad a añadir" });
  await qtyInput.fill(String(quantity));
  await expect(qtyInput).toHaveValue(String(quantity));
  await shop.getByRole("button", { name: "Añadir a mi bolsa" }).tap();
  await shop.getByRole("link", { name: "Ver mi bolsa" }).tap();
  const bag = shop.getByRole("main", { name: "Mi bolsa de compras" });
  await expect(bag.locator(".cart-line")).toContainText("50 ml");
  await bag.getByLabel("Tu nombre", { exact: true }).fill("Cliente de prueba");
  await bag.getByLabel("Celular boliviano").fill("71122334");
  await bag
    .getByRole("radio", { name: "Delivery local", exact: true })
    .check();
  await bag
    .getByLabel("Zona de entrega")
    .selectOption({ label: "Browser delivery zone · Bs 12,00" });
  await bag
    .getByLabel("Dirección y referencias")
    .fill("Dirección de prueba para entrega");
  await bag.getByRole("checkbox", { name: /Acepto/ }).check();
  await expect(bag.locator(".cart-total")).toContainText(
    "Bs " + (quantity * 40 + 12) + ",00",
  );
  const submit = bag.getByRole("button", {
    name: "Registrar y solicitar por WhatsApp",
  });
  await submit.tap();
  await expect(submit).toHaveCount(0);
  await bag.getByRole("link", { name: "Seguimiento", exact: true }).tap();
  const code = shop.locator(".tracking-card h1");
  await expect(code).toHaveText(/^MS-/);
  return (await code.innerText()).trim();
}

async function track(shop: Page, state: string, text?: string) {
  const card = shop.locator(".tracking-card");
  await card.getByRole("button", { name: "Actualizar estado" }).tap();
  await expect(card.locator(".badge")).toHaveText(state);
  if (text) await expect(card).toContainText(text);
}
async function openOrder(panel: Page, code: string) {
  await panel.goto("/admin/pedidos");
  await panel
    .getByRole("row")
    .filter({ hasText: code })
    .getByRole("button", { name: "Ver detalle" })
    .click();
  await expect(dialog(panel, code)).toContainText(selectedSku);
}
async function registerMoney(panel: Page, code: string, refund = false) {
  await dialog(panel, code)
    .getByRole("button", {
      name: refund ? "Registrar reembolso" : "Registrar cobro",
      exact: true,
    })
    .click();
  const form = dialog(
    panel,
    refund ? "Registrar dinero devuelto" : "Registrar cobro manual",
  );
  await expect(
    form.getByRole("radio", { name: "Efectivo", exact: true }),
  ).toBeChecked();
  await form.getByRole("checkbox").check();
  await form
    .getByRole("button", {
      name: refund ? "Confirmar reembolso manual" : "Confirmar cobro recibido",
    })
    .click();
  await expect(form).toBeHidden();
}
async function cancel(panel: Page, code: string, inTransit = false) {
  await dialog(panel, code)
    .getByRole("button", { name: "Cancelar pedido", exact: true })
    .click();
  const form = dialog(panel, "Cancelar pedido");
  await form
    .getByLabel("Motivo obligatorio")
    .fill("Cancelación solicitada por la cliente de prueba");
  if (inTransit) {
    await form.getByRole("button", {name:"Confirmar cambio"}).click();
    await expect(form).toBeVisible();
    await form.getByRole("checkbox", {name:/productos del reparto/}).check();
  }
  await form.getByRole("button", { name: "Confirmar cambio" }).click();
  await expect(form).toBeHidden();
}

export function registerMobileOrderLifecycle() {
  test("mobile customer lifecycle reconciles delivery, restocked and damaged returns, paid and unpaid cancellations", async ({
    page: panel,
    browser,
  }) => {
    const post = async (path: string, data: unknown) => {
      const response = await panel.request.post("/api/v1/admin/" + path, {
        data,
        headers: {
          Origin: "http://localhost:8789",
          "Idempotency-Key": crypto.randomUUID(),
        },
      });
      expect(response.ok(), await response.text()).toBe(true);
      return response.json();
    };
    const get = async (path: string) => {
      const res = await panel.request.get("/api/v1/admin/" + path);
      expect(res.ok()).toBe(true);
      return res.json();
    };
    const old = (await get("cash/current")).current;
    if (old)
      await post("cash/sessions/" + old.id + "/close", {
        counted: old.current_expected,
        reason: "Fin del turno de prueba anterior",
      });
    const session = await post("cash/sessions", {
      register_name: "Pedidos de la sucursal",
      opening: 20000,
    });
    await post("products", {
      name: product,
      category_id: null,
      published: true,
      variants: [
        {
          sku: "VIAJE-30",
          attributes: "30 ml",
          options: [{ name: "Contenido", value: "30 ml" }],
          price: 2500,
          cost: 850,
          minimum: 1,
          initial_stock: 4,
        },
        {
          sku: selectedSku,
          attributes: "50 ml",
          options: [{ name: "Contenido", value: "50 ml" }],
          price: 4000,
          cost: 1200,
          minimum: 1,
          initial_stock: 8,
        },
      ],
    });
    async function balances(physical: number, reserved: number, cash: number) {
      const [products, shift] = await Promise.all([
        get("products"),
        get("cash/current"),
      ]);
      expect(
        products.find((v: { sku: string }) => v.sku === selectedSku),
      ).toMatchObject({
        on_hand: physical,
        reserved,
        available: physical - reserved,
      });
      expect(
        products.find((v: { sku: string }) => v.sku === "VIAJE-30"),
      ).toMatchObject({ on_hand: 4, reserved: 0, available: 4 });
      expect(shift.current.current_expected).toBe(cash);
    }
    const mobile = await monitoredContext(browser, {
      ...devices["Pixel 7"],
      baseURL: "http://localhost:8789",
    });
    const shop = await mobile.newPage();
    try {
      const delivered = await orderFromPhone(shop, 3);
      await track(shop, "Por confirmar");
      await balances(8, 0, 20000);
      await openOrder(panel, delivered);
      await transition(
        panel,
        delivered,
        "Aceptar y reservar",
        "Aceptar y reservar stock",
      );
      await track(shop, "Confirmado");
      await balances(8, 3, 20000);
      await registerMoney(panel, delivered);
      await track(shop, "Confirmado", "Pago recibido · Bs 132,00");
      await balances(8, 3, 33200);
      await transition(
        panel,
        delivered,
        "Listo para entregar",
        "Listo para entregar",
      );
      await track(shop, "Listo para entregar");
      await transition(panel, delivered, "En reparto", "En reparto");
      await track(shop, "En reparto");
      await balances(8, 3, 33200);
      await transition(panel, delivered, "Confirmar entrega", "Entregado");
      await track(shop, "Entregado");
      await balances(5, 0, 33200);
      for (const [reason, restock, beforeRefund, afterRefund] of [
        ["Envase precintado", true, 33200, 29200],
        ["Envase dañado", false, 29200, 25200],
      ] as const) {
        await dialog(panel, delivered)
          .getByRole("button", { name: "Devolver", exact: true })
          .click();
        const form = dialog(panel, "Registrar devolución");
        await expect(form).toContainText(selectedSku);
        await form.getByLabel("Cantidad", { exact: true }).fill("1");
        await form.getByLabel("Motivo", { exact: true }).fill(reason);
        await form.getByRole("checkbox").setChecked(restock);
        await form
          .getByRole("button", { name: "Registrar devolución", exact: true })
          .click();
        await expect(form).toBeHidden();
        await track(shop, "Entregado", "Reembolso pendiente · Bs 40,00");
        await balances(6, 0, beforeRefund);
        await registerMoney(panel, delivered, true);
        await track(
          shop,
          "Entregado",
          "Dinero reembolsado · Bs " + (restock ? "40" : "80") + ",00",
        );
        await balances(6, 0, afterRefund);
      }
      await shop.screenshot({
        path: "outputs/browser-artifacts/cliente-devolucion-movil.png",
        fullPage: true,
      });
      await closeDialog(panel, delivered);
      await expect(
        panel.getByRole("row").filter({ hasText: delivered }),
      ).toContainText("Reembolso parcial");
      const cancelled = await orderFromPhone(shop, 2);
      await openOrder(panel, cancelled);
      await transition(
        panel,
        cancelled,
        "Aceptar y reservar",
        "Aceptar y reservar stock",
      );
      await balances(6, 2, 25200);
      await registerMoney(panel, cancelled);
      await balances(6, 2, 34400);
      await transition(panel,cancelled,"Listo para entregar","Listo para entregar");
      await transition(panel,cancelled,"En reparto","En reparto");
      await track(shop,"En reparto");
      const inTransit = (await get("orders")).find((order:{code:string}) => order.code === cancelled);
      const missingConfirmation = await panel.request.post("/api/v1/admin/orders/"+inTransit.id+"/transition", {
        headers:{Origin:"http://localhost:8789","Idempotency-Key":crypto.randomUUID()},
        data:{status:"CANCELLED",version:inTransit.version,reason:"Cliente cancela durante el reparto"},
      });
      expect(missingConfirmation.status()).toBe(409);
      expect((await missingConfirmation.json()).code).toBe("STOCK_IN_TRANSIT");
      await balances(6,2,34400);
      await cancel(panel, cancelled, true);
      await balances(6, 0, 34400);
      await track(shop, "Cancelado", "Reembolso pendiente · Bs 92,00");
      await registerMoney(panel, cancelled, true);
      await balances(6, 0, 25200);
      await track(shop, "Cancelado", "Dinero reembolsado · Bs 92,00");
      await expect(shop.locator(".tracking-card")).not.toContainText(
        "Reembolso pendiente",
      );
      await closeDialog(panel, cancelled);
      await panel.getByRole("button", { name: /^Cancelados/ }).click();
      await expect(
        panel.getByRole("row").filter({ hasText: cancelled }),
      ).toContainText("Reembolsado");
      const unpaid = await orderFromPhone(shop, 1);
      await openOrder(panel, unpaid);
      await cancel(panel, unpaid);
      await track(shop, "Cancelado", "Sin cobro pendiente");
      await balances(6, 0, 25200);
      const entries = (await get("cash/movements")).filter(
        (m: { session_id: string }) => m.session_id === session.id,
      );
      expect(
        entries
          .map((m: { amount: number }) => m.amount)
          .sort((a: number, b: number) => a - b),
      ).toEqual([-9200, -4000, -4000, 9200, 13200]);
      const ledger = (await get("inventory/movements")).filter(
        (m: { sku: string }) => m.sku === selectedSku,
      );
      expect(ledger.map((m: { type: string }) => m.type).sort()).toEqual([
        "INITIAL",
        "RELEASE",
        "RESERVE",
        "RESERVE",
        "RETURN_IN",
        "SALE_OUT",
      ]);
      await panel.goto("/admin/caja");
      await panel
        .getByRole("button", { name: "Cerrar caja", exact: true })
        .click();
      const count = dialog(panel, "Arqueo y cierre de caja");
      await count.getByLabel("Efectivo contado").fill("252");
      await count
        .getByLabel("Observaciones / motivo de diferencia")
        .fill("Arqueo de pedidos");
      await count.getByRole("button", { name: "Confirmar cierre" }).click();
      await expect(count).toBeHidden();
      const shifts = await get("cash/sessions");
      expect(
        shifts.find((s: { id: string }) => s.id === session.id),
      ).toMatchObject({ expected: 25200, counted: 25200, difference: 0 });
      expect(errors).toEqual([]);
    } finally {
      await mobile.close();
    }
  });
}
