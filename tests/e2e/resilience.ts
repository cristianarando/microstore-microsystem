import { test, expect } from "@playwright/test";
import { dialog, signIn, transition, monitoredContext, journey, sellerEmail } from "./fixtures";

export function registerResilience() {
  test("pickup requests recover from network failures, persist bags and cancel paid orders safely", async ({
    page,
    browser,
  }) => {
    const context = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
    });
    const shop = await context.newPage();
    let code = "",
      tracking = "";
    try {
      await context.addInitScript(() => {
        Object.defineProperty(navigator.clipboard, "writeText", {
          value: () =>
            Promise.reject(
              new DOMException("Test permission denial", "NotAllowedError"),
            ),
          configurable: true,
        });
      });
      await shop.goto("/catalogo");
      await shop.route("**/api/v1/public/quote", (route) =>
        route.abort("connectionfailed"),
      );
      await shop
        .locator(".store-product")
        .filter({ hasText: "Browser product" })
        .click();
      await shop.getByRole("main", { name: "Browser product" })
        .getByLabel("Elige tu variante")
        .selectOption({ label: "S / Verde · Bs 19,99" });
      await shop.getByRole("main", { name: "Browser product" })
        .getByRole("button", { name: "Añadir a mi bolsa", exact: true })
        .click();
      await shop.getByRole("link", { name: "Ver mi bolsa", exact: true }).click();
      const bag = shop.getByRole("main", { name: "Mi bolsa de compras" });
      await expect(bag.getByRole("alert")).toContainText("No se pudo conectar");
      await shop.route("**/api/v1/public/availability", (route) =>
        route.abort("connectionfailed"),
      );
      await bag
        .getByRole("button", {
          name: "Revisar precios y disponibilidad actuales",
          exact: true,
        })
        .click();
      await expect(bag.getByRole("alert")).toContainText("No se pudo conectar");
      await shop.unroute("**/api/v1/public/availability");
      await shop.unroute("**/api/v1/public/quote");
      await bag
        .getByRole("button", {
          name: "Revisar precios y disponibilidad actuales",
          exact: true,
        })
        .click();
      await expect(
        bag.getByRole("button", {
          name: "Registrar y solicitar por WhatsApp",
          exact: true,
        }),
      ).toBeEnabled();
      await shop.goto("/carrito");
      await expect(bag).toContainText("Browser product");
      await expect(
        bag.getByRole("radio", { name: "Retiro en tienda", exact: true }),
      ).toBeChecked();
      await expect(bag.locator(".cart-total")).toContainText("19,99");
      await bag
        .getByLabel("Tu nombre", { exact: true })
        .fill("Browser pickup shopper");
      await bag.getByLabel("Celular boliviano").fill("71000001");
      await bag.getByRole("checkbox", { name: /Acepto los/ }).check();
      await bag
        .getByRole("button", {
          name: "Registrar y solicitar por WhatsApp",
          exact: true,
        })
        .click();
      const result = shop.locator(".last-order");
      await expect(result).toContainText("está registrada");
      code = (await result.innerText()).match(/MS-\d{8}-[A-Z0-9]+/)![0];
      tracking = (await result
        .getByRole("link", { name: "Seguimiento", exact: true })
        .getAttribute("href"))!;
      await result
        .getByRole("button", { name: "Copiar mensaje", exact: true })
        .click();
      await expect(result.getByRole("status")).toContainText("No se pudo copiar");
      await shop.reload();
      await expect(result).toContainText(code);
      await page.goto("/admin/pedidos");
      await page
        .getByRole("row")
        .filter({ hasText: code })
        .getByRole("button", { name: "Ver detalle", exact: true })
        .click();
      await transition(
        page,
        code,
        "Aceptar y reservar",
        "Aceptar y reservar stock",
      );
      await dialog(page, code)
        .getByRole("button", { name: "Registrar cobro", exact: true })
        .click();
      const payment = dialog(page, "Registrar cobro manual");
      await payment
        .getByRole("radio", { name: "Transferencia", exact: true })
        .check();
      await payment
        .getByRole("checkbox", { name: /Confirmo que recibí/ })
        .check();
      await payment
        .getByRole("button", { name: "Confirmar cobro recibido", exact: true })
        .click();
      await expect(payment).not.toBeVisible();
      await shop.goto(tracking);
      await expect(shop.getByText(/Pago recibido/)).toBeVisible();
      await expect(shop.getByRole("img", { name: "QR bancario del comercio" })).toHaveCount(0);
      await dialog(page, code)
        .getByRole("button", { name: "Cancelar pedido", exact: true })
        .click();
      const cancel = dialog(page, "Cancelar pedido");
      await cancel
        .getByLabel("Motivo obligatorio")
        .fill("Customer requested cancellation after payment");
      await cancel
        .getByRole("button", { name: "Confirmar cambio", exact: true })
        .click();
      await expect(cancel).not.toBeVisible();
      await expect(dialog(page, code)).toContainText(
        "Hay un cobro que requiere devolución",
      );
      await dialog(page, code)
        .getByRole("button", { name: "Registrar reembolso", exact: true })
        .click();
      const refund = dialog(page, "Registrar dinero devuelto");
      await refund
        .getByRole("radio", { name: "Transferencia", exact: true })
        .check();
      await refund
        .getByRole("checkbox", { name: /Confirmo que devolví/ })
        .check();
      await refund
        .getByRole("button", { name: "Confirmar reembolso manual", exact: true })
        .click();
      await expect(refund).not.toBeVisible();
      await expect(dialog(page, code)).not.toContainText(
        "Hay un cobro que requiere devolución",
      );
      await shop.goto(tracking);
      await expect(shop.locator(".tracking-card")).toContainText("Cancelado");
      await expect(shop.locator(".tracking-card")).toContainText(
        "La solicitud fue cancelada",
      );
      for (const route of ["/terminos", "/privacidad"]) {
        await shop.goto(route);
        await expect(shop.getByRole("heading", { level: 1 })).toBeVisible();
      }
    } finally {
      await context.close();
    }
  });
  test("revoking another employee session invalidates its browser access", async ({
    browser,
  }) => {
    const first = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
      userAgent: "Microstore acceptance primary",
    });
    const second = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
      userAgent: "Microstore acceptance secondary",
    });
    try {
      const a = await first.newPage(),
        b = await second.newPage();
      await signIn(a, sellerEmail, journey.sellerPassword);
      await signIn(b, sellerEmail, journey.sellerPassword);
      await a.goto("/admin/cuenta");
      await a
        .getByRole("row")
        .filter({ hasText: "Microstore acceptance secondary" })
        .getByRole("button", { name: "Cerrar sesión", exact: true })
        .click();
      await b.reload();
      await expect(
        b.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
      ).toBeVisible();
      await expect(
        a.getByRole("heading", { name: "Mi cuenta y seguridad", exact: true }),
      ).toBeVisible();
    } finally {
      await first.close();
      await second.close();
    }
  });
}
