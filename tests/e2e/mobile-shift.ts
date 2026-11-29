import { devices, expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { dialog, monitoredContext } from "./fixtures";

const password = "Turno-movil-prueba-2026";
const sku = "MOVIL-TIN-50";

async function login(page: Page, email: string) {
  await page.goto("/admin");
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
}

export function registerMobileShift() {
  test("mobile shift reconciles a seller's sale with the owner's cash and the inventory employee's ledger", async ({
    page: owner,
    browser,
  }) => {
    const post = (path: string, data: unknown) =>
      owner.request.post("/api/v1/admin/" + path, {
        headers: {
          Origin: "http://localhost:8789",
          "Idempotency-Key": crypto.randomUUID(),
        },
        data,
      });
    for (const [name, role] of [
      ["caja", "SELLER"],
      ["stock", "INVENTORY"],
    ]) {
      const response = await post("team", {
        name: "Turno " + name,
        email: name + "@turno.test",
        password,
        role,
      });
      expect(response.ok(), await response.text()).toBe(true);
    }
    const created = await post("products", {
      name: "Tinta de mostrador",
      category_id: null,
      published: false,
      variants: [
        {
          sku,
          attributes: "Azul · 50 ml",
          price: 2490,
          cost: 1000,
          minimum: 1,
          initial_stock: 5,
        },
      ],
    });
    expect(created.status()).toBe(201);
    const mobile = await monitoredContext(browser, {
      ...devices["Pixel 7"],
      baseURL: "http://localhost:8789",
    });
    const warehouse = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
      viewport: { width: 390, height: 844 },
    });
    const seller = await mobile.newPage(),
      stock = await warehouse.newPage();
    try {
      await login(stock, "stock@turno.test");
      await expect(stock).toHaveURL(/\/admin\/inventario$/);
      await stock.goto("/admin");
      await expect(
        stock.getByRole("heading", { name: "Inventario", exact: true }),
      ).toBeVisible();
      await stock.getByRole("button", { name: "Abrir menú" }).click();
      await expect(
        stock
          .locator("#admin-sidebar")
          .getByRole("link", { name: "Caja", exact: true }),
      ).toHaveCount(0);
      await expect(
        stock.getByRole("link", { name: "Nueva venta", exact: true }),
      ).toHaveCount(0);
      await stock.locator(".wordmark").click();
      await stock
        .getByRole("textbox", { name: "Buscar producto o SKU…" })
        .fill("tinta 50 ml");
      const balance = stock.getByRole("row").filter({ hasText: sku });
      await expect(balance.getByRole("cell").nth(4)).toHaveText("5");
      expect(
        await stock
          .locator(".mobile-records")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await login(seller, "caja@turno.test");
      await expect(seller).toHaveURL(/\/pos$/);
      await seller.goto("/admin");
      await expect(
        seller.getByRole("heading", { name: "Punto de venta", exact: true }),
      ).toBeVisible();
      await seller.getByRole("button", { name: "Abrir menú" }).click();
      await expect(
        seller
          .locator("#admin-sidebar")
          .getByRole("link", { name: "Inventario", exact: true }),
      ).toHaveCount(0);
      await seller.locator(".wordmark").click();
      await seller.getByRole("link", { name: /Abrir mi caja/ }).click();
      await seller
        .getByRole("button", { name: "Abrir caja", exact: true })
        .click();
      const open = dialog(seller, "Abrir sesión de caja");
      await open.getByLabel("Nombre de la caja").fill("Mostrador móvil");
      await open.getByLabel("Fondo inicial en efectivo").fill("100");
      await open
        .getByRole("button", { name: "Abrir caja", exact: true })
        .click();
      await expect(open).toBeHidden();
      await seller
        .getByRole("link", { name: "Nueva venta", exact: true })
        .click();
      await seller.getByPlaceholder(/Buscar nombre, SKU/).fill(sku);
      const item = seller
        .locator(".pos-product")
        .filter({ hasText: "Tinta de mostrador" });
      await item.tap();
      await seller.getByRole("button", { name: /Venta actual \(1\)/ }).tap();
      await seller.locator(".pos-cart").getByRole("spinbutton").fill("4");
      await seller.screenshot({
        path: "outputs/browser-artifacts/turno-venta-movil.png",
      });
      expect(
        await seller.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await balance.getByRole("button", { name: "Ajustar" }).click();
      const adjustment = dialog(stock, "Ajustar · Tinta de mostrador");
      await adjustment.getByLabel("Variación de unidades").fill("-6");
      await expect(
        adjustment.getByRole("button", { name: "Registrar ajuste" }),
      ).toBeDisabled();
      await adjustment.getByLabel("Variación de unidades").fill("-2");
      await adjustment
        .getByLabel("Motivo del ajuste")
        .fill("Conteo físico en el turno");
      await adjustment
        .getByRole("button", { name: "Registrar ajuste" })
        .click();
      await expect(adjustment).toBeHidden();
      const charge = seller
        .locator(".pos-cart")
        .getByRole("button", { name: /^Cobrar/ });
      await charge.tap();
      await expect(
        seller.locator(".pos-cart").getByRole("status"),
      ).toContainText("de 4 a 3");
      await expect(charge).toHaveText(/74,70/);
      await charge.tap();
      const payment = dialog(seller, "Cobrar y finalizar");
      await expect(payment.getByLabel("Descuento autorizado (Bs)")).toHaveCount(
        0,
      );
      await payment.getByLabel("Efectivo recibido").fill("70");
      await expect(
        payment.getByRole("button", { name: "Cobrar y finalizar" }),
      ).toBeDisabled();
      await payment.getByLabel("Efectivo recibido").fill("100");
      await expect(payment.locator(".change-row")).toContainText("25,30");
      const scan = await new AxeBuilder({ page: seller })
        .include("dialog[open]")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze();
      expect(
        scan.violations.map((v) => [v.id, v.nodes.map((n) => n.target)]),
      ).toEqual([]);
      let code = "";
      await seller.route(
        "**/api/v1/pos/checkout",
        async (route) => {
          const result = await route.fetch();
          expect(result.status()).toBe(201);
          code = (await result.json()).code;
          await route.abort("connectionfailed");
        },
        { times: 1 },
      );
      await payment.getByRole("button", { name: "Cobrar y finalizar" }).tap();
      await expect(
        payment.getByRole("button", { name: "Verificar cobro" }),
      ).toBeEnabled();
      await seller.reload();
      await dialog(seller, "Cobrar y finalizar")
        .getByRole("button", { name: "Verificar cobro" })
        .tap();
      const success = dialog(seller, "Venta registrada");
      await expect(success).toContainText(code);
      await success.getByRole("button", { name: "Ver comprobante" }).tap();
      const receipt = seller.getByRole("dialog").filter({ hasText: code });
      await expect(receipt).toContainText(
        "Efectivo recibido Bs 100,00 · Vuelto Bs 25,30",
      );
      await expect(
        receipt.getByRole("button", { name: "Devolver" }),
      ).toHaveCount(0);
      expect(
        await receipt
          .locator(".table-scroll")
          .evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await seller.screenshot({
        path: "outputs/browser-artifacts/turno-comprobante-movil.png",
      });
      await seller.evaluate(() => {
        window.print = () => {};
      });
      await receipt.getByRole("button", { name: "Imprimir comprobante" }).tap();
      await expect(seller.locator("#print-receipt")).toContainText(
        "Vuelto: Bs 25,30",
      );
      await expect(seller.locator("#print-receipt")).toBeHidden();
      await seller.emulateMedia({ media: "print" });
      await expect(seller.locator("#print-receipt")).toBeVisible();
      await seller.emulateMedia({ media: "screen" });
      await seller.evaluate(() =>
        window.dispatchEvent(new Event("afterprint")),
      );
      await expect(seller.locator("#print-receipt")).toHaveCount(0);
      await stock.reload();
      await expect(balance.getByRole("cell").nth(4)).toHaveText("0");
      await stock
        .getByRole("button", { name: "Kardex de movimientos" })
        .click();
      await stock
        .getByRole("textbox", { name: "Buscar producto o SKU…" })
        .fill("tinta azul");
      const movement = stock
        .getByRole("row")
        .filter({ hasText: sku })
        .filter({
          has: stock.getByRole("cell", { name: "Venta", exact: true }),
        });
      await expect(movement).toHaveCount(1);
      await expect(movement).toContainText("-3");
      await owner.goto("/admin/ventas");
      const sale = owner.getByRole("row").filter({ hasText: code });
      await expect(sale).toHaveCount(1);
      await expect(sale).toContainText("74,70");
      await owner.goto("/admin/caja");
      await expect(
        owner.getByRole("row").filter({ hasText: code }),
      ).toContainText("74,70");
      await expect(
        owner.getByRole("button", { name: "Cerrar turno de Turno caja" }),
      ).toBeVisible();
      await receipt.getByRole("button", { name: "Cerrar", exact: true }).tap();
      await seller.goto("/admin/caja");
      await expect(
        seller.getByRole("row").filter({ hasText: code }),
      ).toBeVisible();
      expect(
        await seller
          .locator(".mobile-records")
          .evaluateAll((tables) =>
            tables.every((el) => el.scrollWidth <= el.clientWidth),
          ),
      ).toBe(true);
      await seller.getByRole("button", { name: "Cerrar caja" }).tap();
      const close = dialog(seller, "Arqueo y cierre de caja");
      await expect(close).toContainText("174,70");
      await close.getByLabel("Efectivo contado").fill("174.70");
      await close
        .getByLabel("Observaciones / motivo de diferencia")
        .fill("Arqueo conciliado");
      await close.getByRole("button", { name: "Confirmar cierre" }).tap();
      await expect(close).toBeHidden();
      await owner.reload();
      const shift = owner
        .getByRole("row")
        .filter({ hasText: "Mostrador móvil" });
      await expect(shift).toContainText("Cerrada");
      await expect(shift.getByRole("cell").nth(6)).toContainText("Bs 0,00");
    } finally {
      await mobile.close();
      await warehouse.close();
    }
  });
}
