import { test, expect } from "@playwright/test";
import { main, dialog, section, closeDialog, transition, errors, monitoredContext, journey } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { writeFile } from "node:fs/promises";
import path from "node:path";

export function registerOrdersAndOperations() {
  test("public bag, server quote and request tracking persist before WhatsApp", async ({
    browser,
    page,
  }) => {
    const eventsReady = page.waitForResponse(
      (res) =>
        res.url().includes("/api/v1/admin/orders/events") &&
        res.status() === 200,
    );
    await page.goto("/admin/pedidos");
    await eventsReady;
    await expect(
      main(page).getByRole("heading", { name: "Pedidos", exact: true }),
    ).toBeVisible();

    const shopper = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
      ignoreHTTPSErrors: true,
      viewport: { width: 390, height: 844 },
    });
    const shop = await shopper.newPage();
    try {
      await shop.goto("/catalogo");
      await shop
        .getByRole("link", { name: "Categorías", exact: true })
        .click();
      await shop.getByRole("link", { name: /Browser category.*producto/ }).click();
      await shop
        .locator(".store-product")
        .filter({ hasText: "Browser product" })
        .click();
      const product = shop.getByRole("main", { name: "Browser product" });
      await product
        .getByLabel("Elige tu variante")
        .selectOption({ label: "S / Verde · Bs 19,99" });
      await product
        .getByRole("button", { name: "Añadir a mi bolsa", exact: true })
        .click();
      await shop.getByRole("link", { name: "Ver mi bolsa", exact: true }).click();
      const bag = shop.getByRole("main", { name: "Mi bolsa de compras" });
      await bag.getByLabel("Tu nombre", { exact: true }).fill("Browser shopper");
      await bag.getByLabel("Celular boliviano").fill("70000000");
      await bag
        .getByRole("radio", { name: "Delivery local", exact: true })
        .check();
      await bag
        .getByLabel("Zona de entrega")
        .selectOption({ label: "Browser delivery zone · Bs 12,00" });
      await bag
        .getByLabel("Dirección y referencias")
        .fill("Browser delivery destination, La Paz");
      await bag.getByRole("checkbox", { name: /Acepto los/ }).check();
      const request = bag.getByRole("button", {
        name: "Registrar y solicitar por WhatsApp",
        exact: true,
      });
      await expect(request).toBeEnabled();
      await expect(bag.locator(".cart-total")).toContainText("31,99");
      await request.click();
      await expect(bag.getByRole("button", { name: "Registrar y solicitar por WhatsApp" })).toHaveCount(0);
      const result = shop.locator(".last-order");
      await expect(result).toContainText("está registrada");
      journey.onlineCode = (await result.innerText()).match(/MS-\d{8}-[A-Z0-9]+/)![0];
      await expect(
        page.getByRole("complementary", { name: "Aviso de nuevo pedido" }),
      ).toContainText(journey.onlineCode);
      await expect(
        page.getByRole("row").filter({ hasText: journey.onlineCode }),
      ).toBeVisible();
      const whatsapp = result.getByRole("link", {
        name: "Abrir WhatsApp",
        exact: true,
      });
      await expect(whatsapp).toHaveAttribute(
        "href",
        /^https:\/\/wa.me\/59170000000/,
      );
      await result
        .getByRole("link", { name: "Seguimiento", exact: true })
        .click();
      await expect(
        shop.getByRole("heading", { name: journey.onlineCode, exact: true }),
      ).toBeVisible();
      await expect(shop.locator(".tracking-card")).toContainText("Por confirmar");
      await shop.reload();
      await expect(
        shop.getByRole("heading", { name: journey.onlineCode, exact: true }),
      ).toBeVisible();
      await shop.screenshot({
        path: "outputs/browser-artifacts/tracking-mobile.png",
        fullPage: true,
      });
    } finally {
      await shopper.close();
    }
    await expect(
      page.getByRole("row").filter({ hasText: journey.onlineCode }),
    ).toBeVisible();
  });
  test("online acceptance, manual bank payment, delivery transitions and return work", async ({
    page,
  }) => {
    await page.goto("/admin/pedidos");
    await page
      .getByRole("row")
      .filter({ hasText: journey.onlineCode })
      .getByRole("button", { name: "Ver detalle", exact: true })
      .click();
    await transition(
      page,
      journey.onlineCode,
      "Aceptar y reservar",
      "Aceptar y reservar stock",
    );
    await expect(dialog(page, journey.onlineCode).locator(".badge")).toContainText(
      "Confirmado",
    );
    await dialog(page, journey.onlineCode)
      .getByRole("button", { name: "Registrar cobro", exact: true })
      .click();
    const pay = dialog(page, "Registrar cobro manual");
    await pay.getByRole("radio", { name: "QR bancario", exact: true }).check();
    await pay
      .getByLabel("Referencia bancaria (opcional)")
      .fill("BROWSER-PAYMENT-001");
    await pay.getByRole("checkbox", { name: /Confirmo que recibí/ }).check();
    await pay
      .getByRole("button", { name: "Confirmar cobro recibido", exact: true })
      .click();
    await expect(pay).not.toBeVisible();
    await transition(
      page,
      journey.onlineCode,
      "Listo para entregar",
      "Listo para entregar",
    );
    await transition(page, journey.onlineCode, "En reparto", "En reparto");
    await transition(
      page,
      journey.onlineCode,
      "Listo para entregar",
      "Listo para entregar",
    );
    await transition(page, journey.onlineCode, "En reparto", "En reparto");
    await transition(page, journey.onlineCode, "Confirmar entrega", "Entregado");
    await expect(dialog(page, journey.onlineCode).locator(".badge")).toContainText(
      "Entregado",
    );
    await dialog(page, journey.onlineCode)
      .getByRole("button", { name: "Devolver", exact: true })
      .click();
    const ret = dialog(page, "Registrar devolución");
    await ret.getByLabel("Cantidad", { exact: true }).fill("1");
    await ret
      .getByLabel("Motivo", { exact: true })
      .fill("Browser resellable return");
    await ret
      .getByRole("button", { name: "Registrar devolución", exact: true })
      .click();
    await expect(ret).not.toBeVisible();
    await expect(dialog(page, journey.onlineCode)).toContainText("Reembolso pendiente");
    await dialog(page, journey.onlineCode)
      .getByRole("button", { name: "Registrar reembolso", exact: true })
      .click();
    const refund = dialog(page, "Registrar dinero devuelto");
    await refund
      .getByRole("radio", { name: "Transferencia", exact: true })
      .check();
    await refund
      .getByLabel("Referencia del reembolso (opcional)")
      .fill("BROWSER-REFUND-001");
    await refund
      .getByLabel("Nota del reembolso (opcional)")
      .fill("Refund verified by browser test");
    await refund.getByRole("checkbox", { name: /Confirmo que devolví/ }).check();
    await refund
      .getByRole("button", { name: "Confirmar reembolso manual", exact: true })
      .click();
    await expect(refund).not.toBeVisible();
    await expect(dialog(page, journey.onlineCode)).toContainText("Reembolso registrado");
    await closeDialog(page, journey.onlineCode);
    await section(page, "Clientes", "Clientes");
    await expect(
      page.getByRole("row").filter({ hasText: "Browser shopper" }),
    ).toBeVisible();
  });
  test("expenses, private attachments, cash movements and counted close persist", async ({
    page,
  }) => {
    await page.goto("/admin/gastos");
    await page.getByRole("button", { name: "Nuevo gasto", exact: true }).click();
    const expense = dialog(page, "Registrar gasto");
    await expense
      .getByLabel("Descripción", { exact: true })
      .fill("Browser expense");
    await expense.getByLabel("Importe", { exact: true }).fill("5");
    await expense.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(expense).not.toBeVisible();
    const row = page.getByRole("row").filter({ hasText: "Browser expense" });
    await row.getByRole("button", { name: "Comprobantes", exact: true }).click();
    const attachments = dialog(page, "Comprobantes del gasto");
    await attachments
      .getByLabel("Subir imagen de comprobante")
      .setInputFiles(path.resolve("public/icon-192.png"));
    await expect(
      attachments.getByRole("link", { name: /Ver comprobante/ }),
    ).toBeVisible();
    await closeDialog(page, "Comprobantes del gasto");
    await section(page, "Caja", "Caja");
    await page
      .getByRole("button", { name: "Movimiento manual", exact: true })
      .click();
    const movement = dialog(page, "Movimiento manual");
    await movement
      .getByRole("radio", { name: "Ingreso de efectivo", exact: true })
      .check();
    await movement.getByLabel("Importe", { exact: true }).fill("10");
    await movement.getByLabel("Motivo obligatorio").fill("Browser manual income");
    await movement
      .getByRole("button", { name: "Registrar movimiento", exact: true })
      .click();
    await expect(movement).not.toBeVisible();
    await page.getByRole("button", { name: "Cerrar caja", exact: true }).click();
    const close = dialog(page, "Arqueo y cierre de caja");
    await expect(close).toContainText("124,99");
    await close.getByLabel("Efectivo contado").fill("124.99");
    await close
      .getByLabel("Observaciones / motivo de diferencia")
      .fill("Browser exact cash count");
    await close
      .getByRole("button", { name: "Confirmar cierre", exact: true })
      .click();
    await expect(close).not.toBeVisible();
    const closed = page
      .getByRole("row")
      .filter({ hasText: "Browser main register" });
    await expect(closed).toContainText("Cerrada");
    await expect(closed).toContainText("Bs 0,00");
    await page.reload();
    await expect(
      page.getByRole("row").filter({ hasText: "Browser main register" }),
    ).toContainText("Cerrada");
  });
  test("reports, CSV/JSON downloads and audit are available in the UI", async ({
    page,
  }) => {
    await page.goto("/admin/reportes");
    await expect(
      main(page).getByRole("heading", { name: "Reportes", exact: true }),
    ).toBeVisible();
    await expect(main(page)).toContainText("Ventas netas");
    await expect(main(page)).toContainText("Cobros netos");
    await page.getByText("Conciliación de la sucursal", { exact: true }).click();
    await expect(page.getByLabel("Turno de caja")).toBeVisible();
    await expect(main(page)).toContainText("Cobro conciliado");
    const [statement] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Resumen y detalle del período (JSON)" }).click(),
    ]);
    expect(await statement.failure()).toBeNull();
    expect(statement.suggestedFilename()).toMatch(/^microstore-orders-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}\.json$/);
    const [jsonDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Descargar JSON", exact: true }).click(),
    ]);
    await expect(jsonDownload.suggestedFilename()).toBe("microstore-orders.json");
    const [csvDownload] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Descargar CSV", exact: true }).click(),
    ]);
    expect(csvDownload.suggestedFilename()).toBe("microstore-orders.csv");
    await section(page, "Auditoría", "Auditoría");
    await expect(
      page.getByRole("row").filter({ hasText: "Venta POS" }),
    ).toBeVisible();
  });
  test("backups and integrity execute from the owner screen", async ({
    page,
  }) => {
    await page.goto("/admin/respaldos");
    await expect(
      page.getByText("Conciliación correcta", { exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Crear respaldo", exact: true })
      .click();
    await expect(
      page.getByRole("cell", { name: "Completado", exact: true }),
    ).toBeVisible({ timeout: 30000 });
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page
        .getByRole("link", { name: "Respaldo principal", exact: true })
        .first()
        .click(),
    ]);
    expect(download.suggestedFilename()).toMatch(/^microstore-.+\.enc$/);
    await expect(
      page.getByText("Conciliación correcta", { exact: true }),
    ).toBeVisible();
  });
  test("key admin and public screens pass automated WCAG checks without runtime errors", async ({
    page,
  }) => {
    const violations = [];
    const checks = [];
    for (const route of [
      "/admin",
      "/admin/productos",
      "/admin/inventario",
      "/admin/compras",
      "/admin/pedidos",
      "/admin/ventas",
      "/admin/caja",
      "/admin/gastos",
      "/admin/clientes",
      "/admin/reportes",
      "/admin/equipo",
      "/admin/auditoria",
      "/admin/respaldos",
      "/admin/cuenta",
      "/admin/configuracion",
      "/pos",
      "/catalogo",
    ]) {
      await page.goto(route);
      await expect(
        page
          .locator(route === "/catalogo" ? ".store-product" : "main.main")
          .first(),
      ).toBeVisible();
      const results = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      if (
        [
          "/admin",
          "/admin/productos",
          "/admin/reportes",
          "/pos",
          "/catalogo",
        ].includes(route)
      ) {
        const screenshot =
          "outputs/browser-artifacts/" +
          (route.slice(1).replaceAll("/", "-") || "home") +
          ".png";
        await page.screenshot({ path: screenshot, fullPage: true });
        await test
          .info()
          .attach(route, { path: screenshot, contentType: "image/png" });
      }
      checks.push({
        path: route,
        violations: results.violations.length,
        passedRules: results.passes.length,
      });
      violations.push(
        ...results.violations.map((v) => ({
          route,
          id: v.id,
          impact: v.impact,
          nodes: v.nodes.map((n) => ({
            target: n.target,
            summary: n.failureSummary,
          })),
        })),
      );
    }
    await writeFile(
      "outputs/axe-results.json",
      JSON.stringify({ checks, violations }, null, 2),
    );
    expect(violations).toEqual([]);
    expect(errors).toEqual([]);
  });
}
