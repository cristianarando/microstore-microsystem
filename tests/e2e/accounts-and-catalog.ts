import { test, expect } from "@playwright/test";
import { main, dialog, signIn, closeDialog, ownerPassword, monitoredContext, journey, sellerEmail } from "./fixtures";
import path from "node:path";
import { totp } from "../../src/server/core/crypto";

export function registerAccountsAndCatalog() {
  test("staff creation, seller navigation and own password change respect permissions", async ({
    page,
    browser,
  }) => {
    await page.goto("/admin/equipo");
    await page
      .getByRole("button", { name: "Añadir empleado", exact: true })
      .click();
    const employee = dialog(page, "Añadir empleado");
    await employee.getByLabel("Nombre", { exact: true }).fill("Browser Seller");
    await employee.getByLabel("Correo", { exact: true }).fill(sellerEmail);
    await employee.getByLabel("Contraseña inicial").fill(journey.sellerPassword);
    await employee
      .getByRole("radio", { name: "Vendedor / cajero", exact: true })
      .check();
    await employee.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(employee).not.toBeVisible();
    await expect(
      page.getByRole("row").filter({ hasText: sellerEmail }),
    ).toBeVisible();
    const session = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
    });
    const seller = await session.newPage();
    try {
      await signIn(seller, sellerEmail, journey.sellerPassword);
      await expect(seller).toHaveURL(/\/pos$/);
      await expect(
        seller.getByRole("link", { name: "Reportes", exact: true }),
      ).toHaveCount(0);
      await seller.goto("/admin/reportes");
      await expect(main(seller)).toContainText(
        "Tu rol no tiene acceso a esta sección.",
      );
      await seller.goto("/admin/cuenta");
      await seller
        .getByRole("button", { name: "Cambiar contraseña", exact: true })
        .click();
      const change = dialog(seller, "Cambiar contraseña");
      await change.getByLabel("Contraseña actual").fill(journey.sellerPassword);
      await change
        .getByLabel("Nueva contraseña")
        .fill("Browser-seller-changed-2026");
      await change
        .getByRole("button", { name: "Confirmar cambio", exact: true })
        .click();
      journey.sellerPassword = "Browser-seller-changed-2026";
      await expect(
        seller.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
      ).toBeVisible();
      await signIn(seller, sellerEmail, journey.sellerPassword);
      await seller.goto("/admin/cuenta");
      await expect(
        seller.getByRole("row").filter({ hasText: "Este dispositivo" }),
      ).toBeVisible();
    } finally {
      await session.close();
    }
  });
  test("TOTP enrollment, recovery-code login, renewal and disable work through account forms", async ({
    browser,
  }) => {
    const context = await monitoredContext(browser, {
        baseURL: "http://localhost:8789",
      }),
      page = await context.newPage();
    try {
      await signIn(page, sellerEmail, journey.sellerPassword);
      await page.goto("/admin/cuenta");
      await page
        .getByRole("button", { name: "Configurar dos factores", exact: true })
        .click();
      const start = dialog(page, "Configurar dos factores");
      await start.getByLabel("Contraseña actual").fill(journey.sellerPassword);
      await start
        .getByRole("button", {
          name: "Generar clave de autenticación",
          exact: true,
        })
        .click();
      const enrollment = dialog(page, "Vincula tu autenticador");
      const secret = (
        await enrollment.locator(".secret-code").innerText()
      ).trim();
      await enrollment
        .getByLabel("Código de seis dígitos")
        .fill(await totp(secret));
      await enrollment
        .getByRole("button", { name: "Activar dos factores", exact: true })
        .click();
      const recovery = dialog(page, "Guarda tus códigos de recuperación");
      const codes = (await recovery.locator(".recovery-codes").innerText())
        .trim()
        .split("\n");
      expect(codes).toHaveLength(10);
      await closeDialog(page, "Guarda tus códigos de recuperación");
      await expect(main(page)).toContainText(
        "Activa: se requiere un código adicional",
      );
      await page
        .getByRole("button", { name: "Cerrar sesión", exact: true })
        .first()
        .click();
      await signIn(page, sellerEmail, journey.sellerPassword, codes[0]);
      await page.goto("/admin/cuenta");
      await page
        .getByRole("button", {
          name: "Renovar códigos de recuperación",
          exact: true,
        })
        .click();
      const renew = dialog(page, "Renovar códigos de recuperación");
      await renew.getByLabel("Contraseña actual").fill(journey.sellerPassword);
      await renew
        .getByLabel("Código de autenticación o recuperación")
        .fill(codes[1]);
      await renew
        .getByRole("button", { name: "Confirmar cambio", exact: true })
        .click();
      const renewed = dialog(page, "Guarda tus códigos de recuperación");
      const next = (await renewed.locator(".recovery-codes").innerText())
        .trim()
        .split("\n");
      expect(next).toHaveLength(10);
      expect(next).not.toEqual(codes);
      await closeDialog(page, "Guarda tus códigos de recuperación");
      await page
        .getByRole("button", { name: "Desactivar dos factores", exact: true })
        .click();
      const disable = dialog(page, "Desactivar dos factores");
      await disable.getByLabel("Contraseña actual").fill(journey.sellerPassword);
      await disable
        .getByLabel("Código de autenticación o recuperación")
        .fill(next[0]);
      await disable
        .getByRole("button", { name: "Confirmar cambio", exact: true })
        .click();
      await expect(main(page)).toContainText("Añade un código temporal");
    } finally {
      await context.close();
    }
  });
  test("owner-assisted one-use recovery links reset an employee password", async ({
    page,
    browser,
  }) => {
    await page.goto("/admin/equipo");
    const row = page.getByRole("row").filter({ hasText: sellerEmail });
    await row
      .getByRole("button", { name: "Enlace de recuperación", exact: true })
      .click();
    const link = dialog(page, "Recuperación asistida por el propietario");
    await link.getByLabel("Tu contraseña de propietario").fill(ownerPassword);
    await link
      .getByLabel("Cómo verificaste la identidad")
      .fill("Browser verified identity fixture");
    await link
      .getByRole("button", { name: "Crear enlace de un solo uso", exact: true })
      .click();
    const url = await link.getByLabel("Enlace de recuperación").inputValue();
    expect(url).toContain("/recuperar#token=");
    const context = await monitoredContext(browser, {
        baseURL: "http://localhost:8789",
      }),
      employee = await context.newPage();
    try {
      await employee.goto(url);
      await employee
        .getByLabel("Nueva contraseña")
        .fill("Browser-seller-recovered-2026");
      await employee
        .getByRole("button", { name: "Actualizar contraseña", exact: true })
        .click();
      await expect(
        employee.getByText("Contraseña actualizada.", { exact: false }),
      ).toBeVisible();
      journey.sellerPassword = "Browser-seller-recovered-2026";
      await signIn(employee, sellerEmail, journey.sellerPassword);
      await expect(employee).toHaveURL(/\/pos$/);
      await employee.goto(url);
      await employee
        .getByLabel("Nueva contraseña")
        .fill("Browser-seller-second-reset-2026");
      await employee
        .getByRole("button", { name: "Actualizar contraseña", exact: true })
        .click();
      await expect(employee.getByRole("alert")).toContainText(
        "El enlace expiró o ya fue usado.",
      );
    } finally {
      await context.close();
    }
  });
  test("variant activation, product editing and archive preserve catalog history", async ({
    page,
  }) => {
    await page.goto("/admin/productos");
    const row = page.getByRole("row").filter({ hasText: "BROWSER-S" });
    for (const active of [false, true]) {
      await row.getByRole("button", { name: "Editar", exact: true }).click();
      const editor = dialog(page, "Editar producto");
      await editor
        .locator(".variant-controls > div")
        .filter({ hasText: "BROWSER-M" })
        .getByRole("button", {
          name: active ? "Activar" : "Desactivar",
          exact: true,
        })
        .click();
      const change = dialog(
        page,
        active ? "Activar variante" : "Desactivar variante",
      );
      await change
        .getByRole("button", { name: "Confirmar", exact: true })
        .click();
      await expect(change).not.toBeVisible();
      await expect(editor).toBeVisible();
      await editor.getByRole("button", { name: "Cerrar", exact: true }).click();
      await expect(editor).not.toBeVisible();
      await page.reload();
    }
    await row.getByRole("button", { name: "Editar", exact: true }).click();
    await dialog(page, "Editar producto")
      .getByLabel("Descripción", { exact: true })
      .fill("Edited through the browser.");
    await dialog(page, "Editar producto")
      .getByRole("button", { name: "Guardar", exact: true })
      .click();
    await expect(dialog(page, "Editar producto")).not.toBeVisible();
    const csvRow = page.getByRole("row").filter({ hasText: "BROWSER-CSV" });
    await csvRow.getByRole("button", { name: "Editar", exact: true }).click();
    page.once("dialog", (confirmation) => confirmation.accept());
    await dialog(page, "Editar producto")
      .getByRole("button", { name: "Archivar producto", exact: true })
      .click();
    await expect(csvRow).toHaveCount(0);
    await page.reload();
    await expect(csvRow).toHaveCount(0);
  });
  test("supplier edits and cancellation of remaining purchase quantities work", async ({
    page,
  }) => {
    await page.goto("/admin/compras");
    const supplier = page
      .getByRole("row")
      .filter({ hasText: "Browser supplier" });
    await supplier.getByRole("button", { name: "Editar", exact: true }).click();
    const edit = dialog(page, "Editar proveedor");
    await edit.getByLabel("Notas", { exact: true }).fill("Updated supplier note");
    await edit.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(supplier).toContainText("Updated supplier note");
    await page
      .getByRole("button", { name: "Cancelar pendiente", exact: true })
      .click();
    const cancel = dialog(page, "Cancelar cantidades pendientes");
    await cancel
      .getByLabel("Motivo", { exact: true })
      .fill("Supplier cannot deliver the remainder");
    await cancel
      .getByRole("button", { name: "Cancelar pendiente", exact: true })
      .click();
    await expect(cancel).not.toBeVisible();
    await expect(
      page.getByRole("button", { name: "Recibir", exact: true }),
    ).toHaveCount(0);
    await page.goto("/admin/inventario");
    await expect(
      page
        .getByRole("row")
        .filter({ hasText: "BROWSER-S" })
        .getByRole("cell")
        .nth(2),
    ).toHaveText("14");
  });
  test("pending expenses settle, private receipts open and customer history is reachable", async ({
    page,
  }) => {
    await page.goto("/admin/gastos");
    await page.getByRole("button", { name: "Nuevo gasto", exact: true }).click();
    const expense = dialog(page, "Registrar gasto");
    await expense
      .getByLabel("Descripción", { exact: true })
      .fill("Browser pending expense");
    await expense.getByLabel("Importe", { exact: true }).fill("7.5");
    await expense
      .getByRole("radio", { name: "Transferencia", exact: true })
      .check();
    await expense
      .getByRole("checkbox", { name: "Ya se pagó este gasto" })
      .uncheck();
    await expense.getByRole("button", { name: "Guardar", exact: true }).click();
    const row = page
      .getByRole("row")
      .filter({ hasText: "Browser pending expense" });
    await expect(
      row.getByRole("button", { name: "Registrar pago", exact: true }),
    ).toBeVisible();
    page.once("dialog", (confirmation) => confirmation.accept());
    await row
      .getByRole("button", { name: "Registrar pago", exact: true })
      .click();
    await expect(row).toContainText("Pagado");
    await page
      .getByRole("row")
      .filter({ hasText: "Browser expense" })
      .getByRole("button", { name: "Comprobantes" })
      .click();
    const [receipt] = await Promise.all([
      page.waitForEvent("popup"),
      dialog(page, "Comprobantes del gasto")
        .getByRole("link", { name: /Ver comprobante/ })
        .click(),
    ]);
    await expect(receipt.locator("img")).toBeVisible();
    await receipt.close();
    await closeDialog(page, "Comprobantes del gasto");
    await page.goto("/admin/clientes");
    await page
      .getByRole("row")
      .filter({ hasText: "Browser shopper" })
      .getByRole("button", { name: "Ver historial" })
      .click();
    await expect(dialog(page, "Historial · Browser shopper")).toContainText(
      journey.onlineCode,
    );
  });
  test("bank POS discounts and receipt recovery survive a reload", async ({
    page,
  }) => {
    await page.goto("/admin/caja");
    await page.getByRole("button", { name: "Abrir caja", exact: true }).click();
    const open = dialog(page, "Abrir sesión de caja");
    await open.getByLabel("Nombre de la caja").fill("Browser second register");
    await open.getByLabel("Fondo inicial en efectivo").fill("0");
    await open.getByRole("button", { name: "Abrir caja", exact: true }).click();
    await expect(open).not.toBeVisible();
    await page.goto("/pos");
    await page
      .getByPlaceholder("Buscar nombre, SKU o código de barras (F2)…")
      .fill("BROWSER-S");
    await page.locator(".pos-product").click();
    await page
      .locator(".pos-cart")
      .getByRole("button", { name: /^Cobrar/ })
      .click();
    const payment = dialog(page, "Cobrar y finalizar");
    await payment
      .getByRole("button", { name: "Transferencia", exact: true })
      .click();
    await payment.getByLabel("Descuento autorizado (Bs)").fill("1.99");
    await payment
      .getByLabel("Referencia bancaria (opcional)")
      .fill("BROWSER-POS-BANK-002");
    await payment
      .getByRole("checkbox", { name: /Verifiqué manualmente/ })
      .check();
    await payment
      .getByRole("button", { name: "Cobrar y finalizar", exact: true })
      .click();
    await expect(dialog(page, "Venta registrada")).toContainText("18,00");
    await page.reload();
    await expect(dialog(page, "Venta registrada")).toContainText("18,00");
    await closeDialog(page, "Venta registrada");
    await expect(page.locator(".pos-cart")).toContainText(
      "Una nueva venta te espera",
    );
  });
  test("brand media, payment settings and maintenance are enforced in the storefront", async ({
    page,
    browser,
  }) => {
    await page.goto("/admin/configuracion");
    for (const [label, alt] of [
      ["Subir logotipo", "Logotipo"],
      ["Subir qr bancario del comercio", "QR bancario del comercio"],
    ]) {
      await page
        .getByLabel(label, { exact: true })
        .setInputFiles(path.resolve("public/icon-192.png"));
      await expect(
        page.getByRole("img", { name: alt, exact: true }),
      ).toBeVisible();
    }
    await expect(page.locator(".store-avatar img")).toBeVisible();
    await page
      .getByRole("checkbox", { name: "QR bancario manual", exact: true })
      .uncheck();
    await page
      .getByRole("checkbox", {
        name: "Modo mantenimiento: bloquear nuevas operaciones",
      })
      .check();
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(
      "se guardaron correctamente",
    );
    const context = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
    });
    const shop = await context.newPage();
    try {
      await shop.goto("/catalogo");
      await expect(
        shop.getByText(/La tienda está en mantenimiento/),
      ).toBeVisible();
      await shop.locator(".store-product").first().click();
      await shop
        .getByRole("button", { name: "Añadir a mi bolsa", exact: true })
        .click();
      await shop.getByRole("link", { name: "Ver mi bolsa", exact: true }).click();
      await expect(shop.getByRole("main", { name: "Mi bolsa de compras" })).toContainText(
        /La tienda no está recibiendo solicitudes/,
      );
      await expect(
        shop.getByRole("main", { name: "Mi bolsa de compras" }).getByRole("button", {
          name: "Registrar y solicitar por WhatsApp",
          exact: true,
        }),
      ).toBeDisabled();
    } finally {
      await context.close();
      await page.goto("/admin/configuracion");
      await page
        .getByRole("checkbox", {
          name: "Modo mantenimiento: bloquear nuevas operaciones",
        })
        .uncheck();
      await page.getByRole("button", { name: "Guardar", exact: true }).click();
      await expect(page.getByRole("status")).toContainText(
        "se guardaron correctamente",
      );
    }
    await page.goto("/pos");
    await page.locator(".pos-product").first().click();
    await page
      .locator(".pos-cart")
      .getByRole("button", { name: /^Cobrar/ })
      .click();
    await expect(
      dialog(page, "Cobrar y finalizar").getByRole("button", {
        name: "QR bancario",
        exact: true,
      }),
    ).toHaveCount(0);
    await closeDialog(page, "Cobrar y finalizar");
    await page.goto("/admin/configuracion");
    await page
      .getByRole("checkbox", { name: "QR bancario manual", exact: true })
      .check();
    await page.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(page.getByRole("status")).toContainText(
      "se guardaron correctamente",
    );
  });
}
