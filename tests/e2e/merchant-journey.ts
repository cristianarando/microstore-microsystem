import { test, expect } from "@playwright/test";
import { main, dialog, section, signIn, ownerEmail, ownerPassword, errors, journey } from "./fixtures";
import path from "node:path";

export function registerMerchantJourney() {
  test("owner setup and authenticated navigation render the actual screens", async ({
    page,
    context,
  }) => {
    await page.goto("/admin");
    await expect(
      page.getByRole("heading", { name: "Configura tu comercio" }),
    ).toBeVisible();
    await page.getByLabel("Código de instalación").fill("browser-setup-fixture");
    await page.getByLabel("Nombre del comercio").fill("Browser acceptance store");
    await page.getByLabel("Tu nombre", { exact: true }).fill("Browser Owner");
    await page.getByLabel("Correo electrónico", { exact: true }).fill(ownerEmail);
    await page.getByLabel("Contraseña", { exact: true }).fill(ownerPassword);
    await page
      .getByRole("button", { name: "Crear comercio", exact: true })
      .click();
    await expect(
      page.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
    ).toBeVisible();
    await signIn(page);
    await expect(
      main(page).getByRole("heading", { name: /Buen día/ }),
    ).toBeVisible();
    journey.ownerCookies = await context.cookies();
    for (const [label, heading] of [
      ["Productos", "Productos"],
      ["Inventario", "Inventario"],
      ["Compras", "Compras y proveedores"],
      ["Pedidos", "Pedidos"],
      ["Ventas", "Ventas"],
      ["Caja", "Caja"],
      ["Gastos", "Gastos"],
      ["Clientes", "Clientes"],
      ["Reportes", "Reportes"],
      ["Equipo", "Equipo"],
      ["Configuración", "Configuración"],
      ["Auditoría", "Auditoría"],
      ["Respaldos", "Respaldos e integridad"],
      ["Mi cuenta", "Mi cuenta y seguridad"],
    ])
      await section(page, label, heading);
    await page.getByRole("link", { name: "Nueva venta", exact: true }).click();
    await expect(
      main(page).getByRole("heading", { name: "Punto de venta" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      main(page).getByRole("heading", { name: "Punto de venta" }),
    ).toBeVisible();
    await page.screenshot({
      path: "outputs/browser-artifacts/pos-desktop.png",
      fullPage: true,
    });
    expect(errors).toEqual([]);
  });
  test("merchant configuration, categories and delivery zones save through forms", async ({
    page,
  }) => {
    await page.goto("/admin/configuracion");
    await expect(
      main(page).getByRole("heading", { name: "Configuración", exact: true }),
    ).toBeVisible();
    await page.getByLabel("WhatsApp del comercio").fill("59170000000");
    await page.getByLabel("Horario", { exact: true }).fill("Lun–Sáb 09:00–18:00");
    await page
      .getByLabel("Dirección del local")
      .fill("Browser test address, La Paz");
    await page
      .getByLabel("Política de privacidad", { exact: true })
      .fill("Browser acceptance privacy fixture.");
    await page
      .getByLabel("Términos de compra y devoluciones")
      .fill("Browser acceptance purchase terms fixture.");
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(
      "se guardaron correctamente",
    );
    await page
      .getByLabel("Dirección del local")
      .fill("Unsaved street, Cochabamba");
    await page
      .getByLabel("Enlace de Google Maps")
      .fill("https://maps.google.com/?q=-17.39,-66.15");
    await expect(main(page)).toContainText("Tienes cambios sin guardar");
    const categoryPanel = page.locator("section.panel").filter({
      has: page.getByRole("heading", { name: "Categorías", exact: true }),
    });
    await categoryPanel
      .getByRole("button", { name: "Añadir", exact: true })
      .click();
    await dialog(page, "Nueva categoría")
      .getByLabel("Nombre", { exact: true })
      .fill("Browser category");
    await dialog(page, "Nueva categoría")
      .getByRole("button", { name: "Guardar", exact: true })
      .click();
    await expect(categoryPanel).toContainText("Browser category");
    await categoryPanel
      .getByRole("button", { name: "Añadir", exact: true })
      .click();
    await dialog(page, "Nueva categoría")
      .getByLabel("Nombre", { exact: true })
      .fill("Temp category");
    await dialog(page, "Nueva categoría")
      .getByRole("button", { name: "Guardar", exact: true })
      .click();
    await expect(categoryPanel).toContainText("Temp category");
    await categoryPanel
      .locator(".setting-row", { hasText: "Temp category" })
      .getByRole("button", { name: "Eliminar", exact: true })
      .click();
    await dialog(page, "Eliminar categoría")
      .getByRole("button", { name: "Eliminar categoría", exact: true })
      .click();
    await expect(categoryPanel).not.toContainText("Temp category");
    const zones = page.locator("section.panel").filter({
      has: page.getByRole("heading", {
        name: "Zonas de delivery",
        exact: true,
      }),
    });
    await zones.getByRole("button", { name: "Añadir", exact: true }).click();
    await dialog(page, "Nueva zona de delivery")
      .getByLabel("Nombre", { exact: true })
      .fill("Browser delivery zone");
    await dialog(page, "Nueva zona de delivery")
      .getByLabel("Tarifa fija")
      .fill("12");
    await dialog(page, "Nueva zona de delivery")
      .getByRole("button", { name: "Guardar", exact: true })
      .click();
    await expect(zones).toContainText("Browser delivery zone");
    await zones.getByRole("button", { name: "Añadir", exact: true }).click();
    await dialog(page, "Nueva zona de delivery")
      .getByLabel("Nombre", { exact: true })
      .fill("Temp zone");
    await dialog(page, "Nueva zona de delivery")
      .getByLabel("Tarifa fija")
      .fill("15");
    await dialog(page, "Nueva zona de delivery")
      .getByRole("button", { name: "Guardar", exact: true })
      .click();
    await expect(zones).toContainText("Temp zone");
    await zones
      .locator(".setting-row", { hasText: "Temp zone" })
      .getByRole("button", { name: "Eliminar", exact: true })
      .click();
    await dialog(page, "Eliminar zona de delivery")
      .getByRole("button", { name: "Eliminar zona", exact: true })
      .click();
    await expect(zones).not.toContainText("Temp zone");
    await expect(page.getByLabel("Dirección del local")).toHaveValue(
      "Unsaved street, Cochabamba",
    );
    await expect(page.getByLabel("Enlace de Google Maps")).toHaveValue(
      "https://maps.google.com/?q=-17.39,-66.15",
    );
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(
      "se guardaron correctamente",
    );
    await page.reload();
    await expect(page.getByLabel("WhatsApp del comercio")).toHaveValue(
      "59170000000",
    );
    await expect(page.getByLabel("Dirección del local")).toHaveValue(
      "Unsaved street, Cochabamba",
    );
    await expect(page.getByLabel("Enlace de Google Maps")).toHaveValue(
      "https://maps.google.com/?q=-17.39,-66.15",
    );
    await expect(categoryPanel).toContainText("Browser category");
    await expect(categoryPanel).not.toContainText("Temp category");
    await expect(zones).toContainText("Browser delivery zone");
    await expect(zones).not.toContainText("Temp zone");
  });
  test("products, variants, images and CSV import persist through the UI", async ({
    page,
  }) => {
    await page.goto("/admin/productos");
    await page
      .getByRole("button", { name: "Nuevo producto", exact: true })
      .click();
    const modal = dialog(page, "Nuevo producto");
    await modal.getByLabel("Nombre del producto").fill("Browser product");
    await modal
      .getByLabel("Categoría", { exact: true })
      .selectOption({ label: "Browser category" });
    await modal
      .getByLabel("Descripción", { exact: true })
      .fill("A real browser test product.");
    await modal.getByLabel("SKU único").fill("BROWSER-S");
    await modal.getByLabel("Nombre de la variante").fill("S / Verde");
    await modal.getByLabel("Precio (Bs)", { exact: true }).fill("19.99");
    await modal.getByLabel("Costo (Bs, opcional)").fill("10");
    await modal.getByLabel("Stock inicial", {exact:true}).fill("10");
    await modal.getByLabel("Mínimo", { exact: true }).fill("2");
    await modal
      .getByRole("button", { name: "Crear producto", exact: true })
      .click();
    await expect(modal).not.toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "BROWSER-S" });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Editar", exact: true }).click();
    await dialog(page, "Editar producto")
      .getByRole("button", { name: "Añadir variante" })
      .click();
    const variant = dialog(page, "Nueva variante");
    await variant.getByLabel("SKU único").fill("BROWSER-M");
    await variant.getByLabel("Nombre de la variante").fill("M / Verde");
    await variant.getByLabel("Precio", { exact: true }).fill("24.99");
    await variant.getByLabel("Costo (opcional)").fill("12");
    await variant.getByLabel("Stock inicial").fill("5");
    await variant
      .getByRole("button", { name: "Añadir variante", exact: true })
      .click();
    await expect(variant).not.toBeVisible();
    await expect(dialog(page, "Editar producto")).toContainText("BROWSER-M");
    await dialog(page, "Editar producto")
      .getByLabel("Imagen del producto")
      .setInputFiles(path.resolve("public/icon-192.png"));
    await expect(dialog(page, "Editar producto")).not.toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "BROWSER-M" }),
    ).toBeVisible();
    await expect(row.locator("img")).toHaveJSProperty("complete", true);
    await page.getByRole("button", { name: "Importar CSV", exact: true }).click();
    const importer = dialog(page, "Importar productos desde CSV");
    await importer.getByLabel("Archivo CSV").setInputFiles({
      name: "browser-products.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "name,sku,attributes,price,cost,initial_stock,minimum\nBrowser CSV product,BROWSER-CSV,Unique,8.50,4.00,7,2\n",
      ),
    });
    await expect(importer).toContainText("1 fila(s) válidas");
    await importer
      .getByRole("button", { name: "Importar 1 producto", exact: true })
      .click();
    await expect(importer).not.toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: "BROWSER-CSV" }),
    ).toBeVisible();
    await page.reload();
    await expect(
      page.getByRole("row").filter({ hasText: "BROWSER-S" }),
    ).toBeVisible();
  });
  test("inventory adjustment, supplier and partial multi-line purchase reconcile", async ({
    page,
  }) => {
    await page.goto("/admin/inventario");
    const stockRow = page.getByRole("row").filter({ hasText: "BROWSER-S" });
    await stockRow.getByRole("button", { name: "Ajustar", exact: true }).click();
    const adjustment = page.getByRole("dialog", {
      name: /Ajustar · Browser product/,
    });
    await adjustment.getByLabel("Variación de unidades").fill("2");
    await adjustment
      .getByLabel("Motivo del ajuste")
      .fill("Browser counted stock correction");
    await adjustment.getByRole("button", { name: "Registrar ajuste" }).click();
    await expect(adjustment).not.toBeVisible();
    await page.getByRole("button", { name: "Kardex de movimientos" }).click();
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "Browser counted stock correction" }),
    ).toBeVisible();
    await section(page, "Compras", "Compras y proveedores");
    await page
      .getByRole("button", { name: "Nuevo proveedor", exact: true })
      .click();
    const supplier = dialog(page, "Nuevo proveedor");
    await supplier.getByLabel("Nombre", { exact: true }).fill("Browser supplier");
    await supplier.getByLabel("Teléfono", { exact: true }).fill("70000000");
    await supplier
      .getByLabel("Notas", { exact: true })
      .fill("Supplier created through browser UI");
    await supplier.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(supplier).not.toBeVisible();
    await page.getByRole("button", { name: "Nueva compra", exact: true }).click();
    const purchase = dialog(page, "Nueva orden de compra");
    await purchase
      .getByLabel("Proveedor", { exact: true })
      .selectOption({ label: "Browser supplier" });
    const line = purchase.locator(".purchase-line-editor").first();
    await line
      .getByLabel("Producto 1", { exact: true })
      .selectOption({ label: "Browser product · S / Verde · BROWSER-S" });
    await line.getByLabel("Cantidad", { exact: true }).fill("3");
    await line.getByLabel("Costo unitario").fill("11");
    await purchase
      .getByRole("button", { name: "Añadir línea", exact: true })
      .click();
    const second = purchase.locator(".purchase-line-editor").nth(1);
    await second
      .getByLabel("Producto 2", { exact: true })
      .selectOption({ label: "Browser product · M / Verde · BROWSER-M" });
    await second.getByLabel("Cantidad", { exact: true }).fill("2");
    await second.getByLabel("Costo unitario").fill("13");
    await purchase
      .getByRole("button", { name: "Crear orden de compra", exact: true })
      .click();
    await expect(purchase).not.toBeVisible();
    const receivedRow = page.getByRole("row").filter({ hasText: "BROWSER-S" });
    for (const qty of ["1", "2"]) {
      await receivedRow
        .getByRole("button", { name: "Recibir", exact: true })
        .click();
      const receipt = dialog(page, "Recibir mercadería");
      await receipt.getByLabel("Cantidad recibida").fill(qty);
      await receipt
        .getByRole("button", { name: "Confirmar recepción", exact: true })
        .click();
      await expect(receipt).not.toBeVisible();
    }
    await expect(
      receivedRow.getByRole("button", { name: "Recibir", exact: true }),
    ).toHaveCount(0);
    await section(page, "Inventario", "Inventario");
    const row = page.getByRole("row").filter({ hasText: "BROWSER-S" });
    await expect(row.getByRole("cell").nth(2)).toHaveText("15");
  });
  test("cash opening, POS payment, change and printable nonfiscal receipt work", async ({
    page,
  }) => {
    await page.goto("/admin/caja");
    await page.getByRole("button", { name: "Abrir caja", exact: true }).click();
    const open = dialog(page, "Abrir sesión de caja");
    await open.getByLabel("Nombre de la caja").fill("Browser main register");
    await open.getByLabel("Fondo inicial en efectivo").fill("100");
    await open.getByRole("button", { name: "Abrir caja", exact: true }).click();
    await expect(open).not.toBeVisible();
    await page.getByRole("link", { name: "Nueva venta", exact: true }).click();
    await page.locator(".pos-product").filter({ hasText: "S / Verde" }).click();
    await expect(page.locator(".pos-cart")).toContainText("Browser product");
    await page
      .locator(".pos-cart")
      .getByRole("button", { name: /^Cobrar/ })
      .click();
    const payment = dialog(page, "Cobrar y finalizar");
    await payment.getByLabel("Efectivo recibido").fill("50");
    await expect(payment.locator(".change-row")).toContainText("30,01");
    await payment
      .getByRole("button", { name: "Cobrar y finalizar", exact: true })
      .click();
    const success = dialog(page, "Venta registrada");
    await expect(success).toContainText("¡Listo! Una venta más.");
    await expect(success).toContainText("NO VÁLIDO COMO FACTURA");
    await success
      .getByRole("button", { name: "Ver comprobante", exact: true })
      .click();
    const detail = page.getByRole("dialog").filter({
      has: page.getByRole("button", {
        name: "Imprimir comprobante",
        exact: true,
      }),
    });
    await page.evaluate(() => {
      window.print = () => {};
    });
    await detail
      .getByRole("button", { name: "Imprimir comprobante", exact: true })
      .click();
    await expect(page.locator("#print-receipt")).toContainText(
      "NO VÁLIDO COMO FACTURA",
    );
    await page.emulateMedia({ media: "print" });
    await page.screenshot({
      path: "outputs/browser-artifacts/nonfiscal-receipt.png",
      fullPage: true,
    });
    await page.emulateMedia({ media: "screen" });
    await detail.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(page.locator(".pos-cart")).toContainText(
      "Una nueva venta te espera",
    );
  });
}
