import { test, expect } from "@playwright/test";
import { main, dialog, signIn, closeDialog, ownerEmail, ownerPassword, errors, monitoredContext, journey } from "./fixtures";

export function registerMobileAndRegressions() {
  test("mobile admin menu, storefront and product detail stay within the viewport", async ({
    browser,
  }) => {
    const context = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await context.addCookies(journey.ownerCookies);
    const page = await context.newPage();
    try {
      for (const [label, title] of [
        ["Productos", "Productos"],
        ["Inventario", "Inventario"],
        ["Pedidos", "Pedidos"],
        ["Caja", "Caja"],
        ["Configuración", "Configuración"],
      ]) {
        await page.goto("/admin");
        await expect(
          page.getByRole("button", { name: "Abrir menú", exact: true }),
        ).toBeVisible();
        await page
          .getByRole("button", { name: "Abrir menú", exact: true })
          .click();
        await page
          .getByRole("link", { name: label, exact: true })
          .first()
          .click();
        await expect(
          main(page).getByRole("heading", { name: title, exact: true }),
        ).toBeVisible();
        expect(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= window.innerWidth,
          ),
        ).toBe(true);
      }
      await page.screenshot({
        path: "outputs/browser-artifacts/admin-mobile.png",
        fullPage: true,
      });
      await page.goto("/catalogo");
      await expect(page.locator(".store-product").first()).toBeVisible();
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      ).toBe(true);
      await page.screenshot({
        path: "outputs/browser-artifacts/storefront-mobile.png",
        fullPage: true,
      });
    } finally {
      await context.close();
    }
  });
  test("safe PWA shell loads offline and never accepts a new financial write", async ({
    page,
    context,
  }) => {
    await page.goto("/pos");
    await expect(
      main(page).getByRole("heading", { name: "Punto de venta", exact: true }),
    ).toBeVisible();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await page.reload();
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await context.setOffline(true);
    await page.reload();
    await expect(
      page.getByText(/Sin conexión\. Se requiere internet/),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
    ).toBeVisible();
    await page.getByLabel("Correo electrónico", { exact: true }).fill(ownerEmail);
    await page.getByLabel("Contraseña", { exact: true }).fill(ownerPassword);
    await page
      .getByRole("button", { name: "Iniciar sesión", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText("Se requiere conexión");
    await context.setOffline(false);
  });

  test("small-price discounts with a free product complete in the POS", async ({
    page,
  }) => {
    for (const [index, price] of [1, 1, 0].entries()) {
      const response = await page.request.post("/api/v1/admin/products", {
        headers: {
          Origin: "http://localhost:8789",
          "Idempotency-Key": crypto.randomUUID(),
        },
        data: {
          name: `Rounding review ${index}`,
          description: "",
          category_id: null,
          published: true,
          variants: [
            {
              sku: `ROUNDING-${index}`,
              attributes: "Única",
              price,
              cost: 0,
              minimum: 0,
              initial_stock: 2,
            },
          ],
        },
      });
      expect(response.status(), await response.text()).toBe(201);
    }
    await page.goto("/pos");
    await page
      .getByPlaceholder("Buscar nombre, SKU o código de barras (F2)…")
      .fill("Rounding review");
    await expect(page.locator(".pos-product")).toHaveCount(3);
    for (let index = 0; index < 3; index++)
      await page.locator(".pos-product").nth(index).click();
    await page
      .locator(".pos-cart")
      .getByRole("button", { name: /^Cobrar/ })
      .click();
    const payment = dialog(page, "Cobrar y finalizar");
    await payment.getByLabel("Descuento autorizado (Bs)").fill("0.01");
    await payment.getByLabel("Efectivo recibido").fill("0.01");
    await payment
      .getByRole("button", { name: "Cobrar y finalizar", exact: true })
      .click();
    await expect(dialog(page, "Venta registrada")).toContainText("0,01");
    await page.reload();
    await expect(dialog(page, "Venta registrada")).toContainText("0,01");
    await closeDialog(page, "Venta registrada");
    expect(
      (await (await page.request.get("/api/v1/admin/integrity")).json()).ok,
    ).toBe(true);
  });

  test("a password change invalidates a previously issued recovery link in the browser", async ({
    page,
    browser,
  }) => {
    const email = "rotation-review@example.test",
      password = "Rotation-review-2026";
    const post = (path: string, data: unknown) =>
      page.request.post("/api/v1" + path, {
        headers: {
          Origin: "http://localhost:8789",
          "Idempotency-Key": crypto.randomUUID(),
        },
        data,
      });
    const created = await post("/admin/team", {
      name: "Rotation review",
      email,
      password,
      role: "SELLER",
    });
    expect(created.status()).toBe(200);
    const { id } = await created.json();
    const issued = await post(`/account/recovery-links/${id}`, {
      password: ownerPassword,
      reason: "Independently verified test identity",
    });
    expect(issued.status()).toBe(200);
    const { url } = await issued.json();
    const context = await monitoredContext(browser, {
      baseURL: "http://localhost:8789",
    });
    try {
      const employee = await context.newPage();
      await signIn(employee, email, password);
      await employee.goto("/admin/cuenta");
      await employee
        .getByRole("button", { name: "Cambiar contraseña", exact: true })
        .click();
      const change = dialog(employee, "Cambiar contraseña");
      await change.getByLabel("Contraseña actual").fill(password);
      await change.getByLabel("Nueva contraseña").fill("Rotation-completed-2026");
      await change
        .getByRole("button", { name: "Confirmar cambio", exact: true })
        .click();
      await expect(
        employee.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
      ).toBeVisible();
      await employee.goto(url);
      await employee
        .getByLabel("Nueva contraseña")
        .fill("Obsolete-recovery-2026");
      await employee
        .getByRole("button", { name: "Actualizar contraseña", exact: true })
        .click();
      await expect(employee.getByRole("alert")).toContainText(
        "El enlace expiró o ya fue usado",
      );
      await signIn(employee, email, "Rotation-completed-2026");
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}
