import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { dialog } from "./fixtures";

export function registerMultiBranch() {
  test("owner opens a second branch, pauses a ticket and collects split tenders on mobile", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/configuracion");
    await page
      .getByRole("button", { name: "Nueva sucursal", exact: true })
      .click();
    const branch = dialog(page, "Nueva sucursal");
    await branch.getByLabel("Nombre", { exact: true }).fill("Sur pruebas");
    await branch.getByLabel("Dirección").fill("Calle Sur 12");
    await branch.getByLabel("WhatsApp").fill("59176543210");
    await branch.getByRole("button", { name: "Guardar" }).click();
    await expect(branch).not.toBeVisible();
    const selector = page.getByLabel("Sucursal activa", { exact: true });
    await selector.selectOption({ label: "Sur pruebas" });
    await expect(selector.locator("option:checked")).toHaveText("Sur pruebas");
    await page.goto("/admin/productos");
    await page.getByRole("button", { name: "Importar CSV" }).click();
    const importer = dialog(page, "Importar productos desde CSV");
    await importer.getByLabel("Archivo CSV").setInputFiles({
      name: "catalogo.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "nombre,sku,precio_bs,costo_promedio_bs,existencias_unidades\nBebida sur,SUR-PAGO,100.00,10.00,8\nPan sur,SUR-PAN,1.00,,20",
      ),
    });
    await importer
      .getByRole("button", { name: "Importar 2 productos" })
      .click();
    await expect(importer).not.toBeVisible();
    const branchId = await selector.inputValue();
    const headers = {
      Origin: "http://localhost:8789",
      "Idempotency-Key": crypto.randomUUID(),
      "X-Branch-Id": branchId,
    };
    const prior = await (
      await page.request.get("/api/v1/admin/branches")
    ).json();
    // The serial merchant journey may have left the owner on duty at Principal.
    for (const b of prior) {
      const h = { ...headers, "X-Branch-Id": b.id };
      const { current } = await (
        await page.request.get("/api/v1/admin/cash/current", { headers: h })
      ).json();
      if (current) {
        const closed = await page.request.post(
          "/api/v1/admin/cash/sessions/" + current.id + "/close",
          {
            headers: h,
            data: {
              counted: current.current_expected,
              expected_balance: current.current_expected,
              reason: "Cierre de prueba",
            },
          },
        );
        expect(closed.ok()).toBe(true);
      }
    }
    const opened = await page.request.post("/api/v1/admin/cash/sessions", {
      headers,
      data: { register_name: "Caja 1", opening: 0 },
    });
    expect(opened.ok()).toBe(true);
    await page.goto("/pos");
    await page.locator(".pos-product").filter({ hasText: "Pan sur" }).click();
    await page.getByRole("button", { name: /Venta actual \(1\)/ }).click();
    await page.getByText("Poner ticket en espera").click();
    await page.getByLabel("Nombre del ticket").fill("Ana");
    await page.getByRole("button", { name: "Pausar ticket" }).click();
    await expect(
      page.getByRole("button", { name: "Retomar Ana" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Productos", exact: true }).click();
    await page
      .locator(".pos-product")
      .filter({ hasText: "Bebida sur" })
      .click();
    await page.getByRole("button", { name: /Venta actual \(1\)/ }).click();
    await page.getByRole("button", { name: /^Cobrar Bs/ }).click();
    const checkout = dialog(page, "Cobrar y finalizar");
    await checkout.getByRole("button", { name: "Pago combinado" }).click();
    await checkout.getByLabel("Efectivo (Bs)", { exact: true }).fill("30");
    await checkout.getByLabel("QR (Bs)", { exact: true }).fill("70");
    await checkout.getByLabel("Efectivo recibido").fill("50");
    await checkout.getByLabel(/Verifiqué manualmente/).check();
    await checkout.getByRole("button", { name: "Cobrar y finalizar" }).click();
    const receipt = dialog(page, "Venta registrada");
    await expect(receipt).toContainText("30,00");
    await expect(receipt).toContainText("70,00");
    await expect(receipt).toContainText("20,00");
    const receiptContrast = await new AxeBuilder({ page })
      .include(".sale-success")
      .withRules(["color-contrast"])
      .analyze();
    expect(receiptContrast.violations).toEqual([]);
    await receipt.getByRole("button", { name: "Nueva venta" }).click();
    await page.getByRole("button", { name: /Venta actual \(0\)/ }).click();
    await page.getByRole("button", { name: "Retomar Ana" }).click();
    await expect(page.locator(".cart-line")).toHaveCount(1);
    await expect(page.locator(".cart-line")).toContainText("Pan sur");
    const { current } = await (
      await page.request.get("/api/v1/admin/cash/current", { headers })
    ).json();
    expect(current.current_expected).toBe(3000);
  });
  test("owner reactivates counting, dispatches five units and reconciles the receiving branch", async ({
    page,
  }) => {
    await page.goto("/admin/productos");
    const branch = page.getByLabel("Sucursal activa", { exact: true });
    await branch.selectOption({ label: "Sur pruebas" });
    const product = page.getByRole("row").filter({ hasText: "SUR-PAGO" });
    await product.getByRole("button", { name: "Editar" }).click();
    const editor = dialog(page, "Editar producto");
    await editor.getByRole("button", { name: "Vender sin conteo" }).click();
    await editor
      .getByRole("button", { name: "Confirmar cambio de modo" })
      .click();
    await editor.getByRole("button", { name: "Activar conteo" }).click();
    await editor
      .getByLabel(/Principal · SUR-PAGO · Último saldo conocido: 0/)
      .fill("0");
    await editor
      .getByLabel(/Sur pruebas · SUR-PAGO · Último saldo conocido: 7/)
      .fill("5");
    await editor
      .getByRole("button", { name: "Confirmar cambio de modo" })
      .click();
    await expect(
      editor.getByRole("button", { name: "Vender sin conteo" }),
    ).toBeVisible();
    await page.goto("/admin/inventario");
    const panel = page
      .locator("details")
      .filter({ hasText: "Conteos físicos y traslados" });
    await panel.locator("summary").click();
    const transferVariant = panel.getByLabel("Variante a trasladar");
    const variantId = await transferVariant
      .locator("option")
      .filter({ hasText: "SUR-PAGO" })
      .getAttribute("value");
    expect(variantId).toBeTruthy();
    await transferVariant.selectOption(variantId!);
    await panel
      .getByLabel("Destino", { exact: true })
      .selectOption("principal");
    await panel.getByLabel("Unidades a trasladar").fill("5");
    await panel.getByRole("button", { name: "Despachar", exact: true }).click();
    await expect(panel).toContainText(/SUR-PAGO · 5 unidades.*En tránsito/);
    await branch.selectOption("principal");
    await expect(branch.locator("option:checked")).toHaveText("Principal");
    await panel.locator("summary").click();
    await panel.getByRole("button", { name: "Confirmar recepción" }).click();
    await expect(panel).toContainText(/SUR-PAGO · 5 unidades.*Recibido/);
    await panel.getByLabel("Variante a contar").selectOption(variantId!);
    await panel
      .getByRole("button", { name: "Iniciar conteo", exact: true })
      .click();
    await panel.getByLabel("Cantidad física", { exact: true }).fill("4");
    await panel.getByRole("button", { name: "Revisar diferencia" }).click();
    await expect(panel).toContainText("Diferencia a aplicar: -1 unidades");
    await panel.getByRole("button", { name: "Aplicar diferencia" }).click();
    await expect(panel).toContainText("Conteo aplicado · diferencia -1");
    const balance = page.getByRole("row").filter({ hasText: "SUR-PAGO" });
    const physical = balance.locator('[data-label="Físico"]');
    const available = balance.locator('[data-label="Disponible"]');
    const soldOut = balance.getByRole("checkbox", {
      name: "Agotado hasta que lo habilites",
    });
    await expect(physical).toHaveText("4");
    await soldOut.click();
    await expect(soldOut).toBeChecked();
    await expect(physical).toHaveText("4");
    await expect(available).toHaveText("0");
    await soldOut.click();
    await expect(available).toHaveText("4");
  });
  test("owner sees the effect before hiding the catalog and can reopen it for browsing only", async ({
    page,
    browser,
  }) => {
    await page.goto("/admin/configuracion");
    const catalog = page.getByRole("checkbox", {
      name: "Catálogo público",
      exact: true,
    });
    const orders = page.getByRole("checkbox", {
      name: "Pedidos online",
      exact: true,
    });
    const save = page.getByRole("button", { name: "Guardar", exact: true });
    await catalog.uncheck();
    await expect(page.getByRole("alert")).toContainText("carritos abiertos");
    await expect(orders).toBeDisabled();
    await expect(
      page.getByRole("checkbox", { name: "Punto de venta", exact: true }),
    ).toBeChecked();
    const shop = await browser.newPage({ baseURL: "http://localhost:8789" });
    try {
      await shop.goto("/catalogo");
      await shop.locator(".store-product").first().click();
      const oldUrl = shop.url();
      await save.click();
      await expect(page.getByRole("status")).toContainText(
        "se guardaron correctamente",
      );
      await shop.goto(oldUrl);
      await expect(
        shop.getByRole("heading", { name: "Catálogo deshabilitado" }),
      ).toBeVisible();
      await shop.goto("/carrito");
      await expect(
        shop.getByRole("heading", { name: "Catálogo deshabilitado" }),
      ).toBeVisible();
      await catalog.check();
      await expect(orders).not.toBeChecked();
      await save.click();
      await expect(page.getByRole("status")).toContainText(
        "se guardaron correctamente",
      );
      await shop.goto(oldUrl);
      await expect(
        shop.getByRole("heading", { name: "Catálogo deshabilitado" }),
      ).toHaveCount(0);
      await expect(
        shop.getByRole("button", { name: "Añadir a mi bolsa", exact: true }),
      ).toHaveCount(0);
      await expect(shop.locator("main h1")).toBeVisible();
    } finally {
      await shop.close();
    }
  });
}
