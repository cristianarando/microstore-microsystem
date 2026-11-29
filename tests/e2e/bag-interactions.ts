import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export function registerBagInteractions() {
  test("adding quantities respects variant stock, keeps the shopper on the product and synchronizes the bag", async ({
    page,
    context,
  }) => {
    const post = (url: string, data: unknown) =>
      page.request.post("/api/v1" + url, {
        headers: {
          Origin: "http://localhost:8789",
          "Idempotency-Key": crypto.randomUUID(),
        },
        data,
      });
    const created = await post("/admin/products", {
      name: "Botella por cantidades",
      published: true,
      category_id: null,
      variants: ["Verde", "Azul"].map((attributes, index) => ({
        attributes,
        sku: "QA-CANT-" + index,
        price: 2000,
        cost: 1000,
        minimum: 0,
        initial_stock: index ? 1 : 4,
      })),
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const product = "/producto/" + id;
    await page.setViewportSize({ width: 320, height: 780 });
    await page.goto(product);
    const qty = page.getByRole("spinbutton", { name: "Cantidad a añadir" });
    const add = page.getByRole("button", { name: "Añadir a mi bolsa" });
    for (const value of ["0", "1.5", "5", ""]) {
      await qty.fill(value);
      await expect(add).toBeDisabled();
    }
    await qty.fill("1");
    await page.getByRole("button", { name: "Aumentar cantidad" }).click();
    await expect(qty).toHaveValue("2");
    await add.click();
    await expect(page.getByRole("status")).toContainText("Añadiste 2 unidades");
    await expect(page).toHaveURL(new RegExp(id + "$"));
    await expect(qty).toHaveAttribute("max", "2");
    await expect(page.locator(".market-detail")).toContainText("2 en tu bolsa");
    await qty.fill("2");
    await add.click();
    await expect(add).toBeDisabled();
    await expect(
      page.getByRole("link", { name: "Mi bolsa, 4 artículos" }),
    ).toBeVisible();
    await page.reload();
    await expect(add).toBeDisabled();
    await page
      .getByLabel("Elige tu variante")
      .selectOption({ label: "Azul · Bs 20,00" });
    await expect(qty).toHaveAttribute("max", "1");
    await expect(add).toBeEnabled();
    await page
      .getByLabel("Elige tu variante")
      .selectOption({ label: "Verde · Bs 20,00" });
    const second = await context.newPage();
    await second.goto("/carrito");
    const line = second.locator(".cart-line");
    await expect(line.getByRole("button", { name: /Sumar/ })).toBeDisabled();
    await line.getByRole("button", { name: /Restar/ }).click();
    await expect(qty).toHaveAttribute("max", "1");
    await expect(add).toBeEnabled();
    const variant = await page.getByLabel("Elige tu variante").inputValue();
    expect(
      (
        await post("/admin/inventory/adjustments", {
          variant_id: variant,
          delta: -2,
          reason: "Verificar cambio de disponibilidad",
        })
      ).ok(),
    ).toBeTruthy();
    await add.click();
    await expect(add).toBeDisabled();
    await expect(
      page.getByRole("link", { name: "Mi bolsa, 3 artículos" }),
    ).toBeVisible();
    await page.getByRole("link", { name: "Ver mi bolsa" }).click();
    await expect(page.locator(".cart-line")).toContainText(
      "Quedan 2 disponibles",
    );
    await expect(
      page.getByRole("button", { name: "Registrar y solicitar por WhatsApp" }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: /Revisar precios y disponibilidad/ })
      .click();
    await expect(
      page.getByRole("link", { name: "Mi bolsa, 2 artículos" }),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await second.close();
  });

  test("text on dark shop navigation remains readable on hover and focus", async ({
    page,
  }) => {
    await page.goto("/catalogo");
    for (const selector of [".market-utility a", ".market-footer a"]) {
      const link = page.locator(selector).first();
      await expect(link).toBeVisible();
      await page.mouse.move(0, 0);
      const original = await link.evaluate((el) => getComputedStyle(el).color);
      await link.hover();
      await expect(link).toHaveCSS("color", original);
      await page.keyboard.press("Tab");
      await link.focus();
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS("color", original);
      const result = await new AxeBuilder({ page })
        .include(selector)
        .withRules(["color-contrast"])
        .analyze();
      expect(result.violations).toEqual([]);
    }
  });
}
