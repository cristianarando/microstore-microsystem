import { test, expect } from "@playwright/test";
import { main, errors } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";

export function registerStorefrontLayout() {
  test("buyers discover, filter and order products across pages on desktop and mobile", async ({
    page,
  }) => {
    const post = (path: string, data: unknown) =>
      page.request.post("/api/v1" + path, {
        headers: {
          Origin: "http://localhost:8789",
          "Idempotency-Key": crypto.randomUUID(),
        },
        data,
      });
    for (const [index, name] of [
      "Ropa",
      "Accesorios",
      "Hogar",
      "Tecnología",
    ].entries()) {
      const category = await post("/admin/categories", { name });
      expect(category.status()).toBe(200);
      const { id } = await category.json();
      const product = await post("/admin/products", {
        name: `Selección ${name}`,
        description: "Producto de prueba de diseño",
        category_id: id,
        published: true,
        variants: [
          {
            sku: `EDITORIAL-${index}`,
            attributes: "Única",
            price: 8900 + index * 1000,
            cost: 4000,
            minimum: 1,
            initial_stock: 4,
          },
        ],
      });
      expect(product.status()).toBe(201);
    }
    // More products than the featured limit make accidental full-catalog rendering observable.
    for (let index = 0; index < 6; index++) {
      const response = await post("/admin/products", {
        name: `Novedad ${index + 1}`,
        category_id: null,
        published: true,
        variants: [
          {
            sku: `CAROUSEL-${index}`,
            attributes: "Única",
            price: 5000,
            cost: 2000,
            minimum: 0,
            initial_stock: 3,
          },
        ],
      });
      expect(response.status()).toBe(201);
    }
    await page.goto("/");
    const nav = page.getByRole("navigation", {
      name: "Navegación de la tienda",
    });
    const track = page.locator(".featured-track");
    await expect(track.locator(".store-product")).toHaveCount(8);
    await page.getByRole("button", { name: "Siguientes destacados" }).click();
    await expect
      .poll(() => track.evaluate((el) => el.scrollLeft))
      .toBeGreaterThan(0);
    await nav.getByRole("link", { name: "Cómo comprar" }).click();
    await expect(page).toHaveURL(/\/como-comprar$/);
    await expect(
      page.getByRole("heading", { name: "Cómo comprar", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("link", {
        name: "Consultar condiciones de compra y devolución",
      })
      .click();
    await expect(page).toHaveURL(/\/terminos$/);
    await page.goBack();
    await nav.getByRole("link", { name: "Categorías", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Categorías", exact: true }),
    ).toBeVisible();
    await page.getByRole("link", { name: /Hogar.*producto/ }).click();
    await expect(page.locator(".market-card")).toHaveCount(1);
    await expect(page.locator(".market-card")).toContainText("Selección Hogar");
    const categoryURL = page.url();
    await page.reload();
    await page.locator(".market-card").click();
    await expect(
      page.getByRole("heading", { name: "Selección Hogar" }),
    ).toBeVisible();
    await page.goBack();
    expect(page.url()).toBe(categoryURL);
    await page.getByRole("searchbox").fill("Selección");
    await page.getByRole("searchbox").press("Enter");
    await expect(page).toHaveURL(/\/catalogo\?q=/);
    await expect(page.locator(".market-card")).toHaveCount(4);
    await page.getByLabel("Ordenar por").selectOption("price_desc");
    await expect(page.locator(".market-card").first()).toContainText(
      "Selección Tecnología",
    );
    await page.getByRole("button", { name: "Agotados", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Sin productos con estos filtros" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Disponibles", exact: true })
      .click();
    await expect(page).toHaveURL(/stock=available/);
    const sidebar = page.getByRole("complementary", {
      name: "Filtrar catálogo",
    });
    await sidebar.getByLabel("Desde").fill("95");
    await sidebar.getByLabel("Hasta").fill("105");
    await sidebar.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.locator(".market-card")).toHaveCount(1);
    await expect(page.locator(".market-card")).toContainText(
      "Selección Accesorios",
    );
    await expect(page.locator(".market-card .stock-badge")).toHaveText(
      "Disponible",
    );
    await page.reload();
    await expect(page.locator(".market-card")).toHaveCount(1);
    for (const width of [390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      const scan = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze();
      expect(scan.violations).toEqual([]);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: /^Filtros/ }).click();
    await expect(page).toHaveURL(/\/filtros\?/);
    const filtersDialog = page.getByRole("dialog", {name:"Filtrar productos"});
    await filtersDialog.getByLabel("Desde", {exact:true}).fill("200");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.getByRole("alert")).toContainText("mínimo");
    await filtersDialog.getByLabel("Desde", {exact:true}).fill("");
    await filtersDialog.getByLabel("Hasta", {exact:true}).fill("");
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    await expect(page.locator(".market-card")).toHaveCount(4);
    await page.getByRole("link", { name: "Mi bolsa, 0 artículos" }).click();
    await expect(
      page.getByRole("heading", { name: "Mi bolsa de compras" }),
    ).toBeVisible();
    await page.goto("/");
    await expect(page.locator(".featured-track .market-card")).toHaveCount(8);
    await page.screenshot({
      path: "outputs/browser-artifacts/editorial-storefront-mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: "outputs/browser-artifacts/editorial-storefront-desktop.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.goto("/admin/reportes");
    await expect(
      main(page).getByRole("heading", { name: "Reportes", exact: true }),
    ).toBeVisible();
    await page.screenshot({
      path: "outputs/browser-artifacts/editorial-admin-reports.png",
      fullPage: true,
    });
  });

  test.afterAll(() => {
    expect(errors).toEqual([]);
  });
}
