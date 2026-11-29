import { test, expect } from "@playwright/test";


export function registerReleaseChecks() {
  test("mobile catalog exposes products and preserves navigation from a product page at different widths", async ({
    page,
  }) => {
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("/catalogo");
      const product = page.locator(".store-product").first();
      await expect(product).toBeVisible();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width);
      if (width <= 390)
        expect((await product.boundingBox())!.y).toBeLessThan(844);
      await product.click();
      await expect(page.getByRole("button", {name:"Añadir a mi bolsa"})).toBeVisible();
      await page.goBack();
      await expect(page.locator(".store-product").first()).toBeVisible();
      await product.click();
      await page.getByRole("link", { name: "Volver al catálogo", exact: true }).click();
      await expect(page).toHaveURL(/\/catalogo(?:[#?].*)?$/);
    }
  });

  test("sold-out filters, variant stock and shared product links agree", async ({ page }) => {
    const name = "Audífonos de prueba";
    const headers = {Origin:"http://localhost:8789","Idempotency-Key":crypto.randomUUID()};
    const item = await page.request.post("/api/v1/admin/products", {headers, data:{
      name, published:true, category_id:null, variants:[
        {sku:"QA-STOCK-A",attributes:"Arena",price:1000,cost:300,minimum:0,initial_stock:0},
        {sku:"QA-STOCK-B",attributes:"Negro",price:1600,cost:400,minimum:0,initial_stock:3},
      ],
    }});
    expect(item.status()).toBe(201);
    await page.goto("/catalogo?q=audifonos+prueba&stock=soldout&max=10");
    const card = page.locator(".market-card");
    await expect(card).toHaveCount(1);
    await expect(card.locator(".stock-badge")).toHaveText("Agotado");
    await card.click();
    const add = page.getByRole("button",{name:"Añadir a mi bolsa"});
    await expect(add).toBeDisabled();
    await page.getByLabel("Elige tu variante").selectOption({label:"Negro · Bs 16,00"});
    await expect(add).toBeEnabled();
    await expect(page).toHaveURL(/variante=/);
    await page.reload();
    await expect(page.getByLabel("Elige tu variante").locator("option:checked")).toHaveText("Negro · Bs 16,00");
    await page.getByRole("link",{name:"Volver al catálogo"}).click();
    await expect(card.locator(".stock-badge")).toHaveText("Agotado");
  });

  test("checkout requires explicit acceptance after a live price change and preserves shopper details", async ({
    page,
  }) => {
    const name = "Producto para cambio de precio";
    const headers = () => ({
      Origin: "http://localhost:8789",
      "Idempotency-Key": crypto.randomUUID(),
    });
    const created = await page.request.post("/api/v1/admin/products", {
      headers: headers(),
      data: {
        name,
        description: "",
        category_id: null,
        published: true,
        variants: [
          {
            sku: "QA-PRICE",
            attributes: "Única",
            price: 1000,
            cost: 400,
            minimum: 0,
            initial_stock: 5,
          },
        ],
      },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    const variant = (
      await (await page.request.get("/api/v1/admin/products")).json()
    ).find((row: { product_id: string }) => row.product_id === id);
    await page.goto("/catalogo");
    await page.getByPlaceholder("¿Qué estás buscando?").fill(name);
    await page.getByRole("button", { name: "Buscar productos" }).click();
    await page.locator(".store-product").filter({ hasText: name }).click();
    await page.getByRole("main", { name, exact: true })
      .getByRole("button", { name: "Añadir a mi bolsa" })
      .click();
    await page.getByRole("link", { name: "Ver mi bolsa", exact: true }).click();
    const bag = page.getByRole("main", { name: "Mi bolsa de compras" });
    await bag.getByLabel("Tu nombre", { exact: true }).fill("Daniela Prueba");
    await bag.getByLabel("Celular boliviano").fill("71000025");
    await bag.getByRole("checkbox", { name: /Acepto los/ }).check();
    const submit = bag.getByRole("button", {
      name: "Registrar y solicitar por WhatsApp",
    });
    await expect(submit).toBeEnabled();
    const updated = await page.request.patch("/api/v1/admin/products/" + id, {
      headers: headers(),
      data: {
        name,
        description: "",
        published: true,
        version: variant.product_version,
        variants: [
          {
            id: variant.id,
            sku: variant.sku,
            attributes: variant.attributes,
            price: 1200,
            minimum: 0,
            version: variant.version,
          },
        ],
      },
    });
    expect(updated.status()).toBe(200);
    await submit.click();
    await bag
      .getByRole("button", {
        name: "Revisar precios y disponibilidad actuales",
      })
      .click();
    await expect(bag.getByRole("status")).toContainText("Total anterior");
    await expect(bag.getByLabel("Tu nombre", { exact: true })).toHaveValue(
      "Daniela Prueba",
    );
    await expect(bag.getByLabel("Celular boliviano")).toHaveValue("71000025");
    await bag
      .getByRole("button", { name: /Aceptar .*12.* y registrar solicitud/ })
      .click();
    await expect(page.locator(".last-order")).toContainText("está registrada");
  });
}
