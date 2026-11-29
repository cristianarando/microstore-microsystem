import { devices, expect, test } from "@playwright/test";
import { monitoredContext } from "./fixtures";

export function registerBranchContact() {
  test("owner configures the branch pin, phone link and monochrome storefront", async ({
    page: owner,
    browser,
  }) => {
    await owner.goto("/admin/configuracion");
    const form = owner
      .locator("form")
      .filter({ has: owner.getByLabel("Dirección del local") });
    const address = await form.getByLabel("Dirección del local").inputValue();
    const maps = "https://maps.app.goo.gl/BranchFixture";
    const embed = "https://www.google.com/maps/embed?pb=!1m1!1d100";
    await expect(
      form.getByRole("radio", { name: "Negro", exact: true }),
    ).toBeChecked();
    await form.getByLabel("Enlace de Google Maps").fill(maps);
    await form
      .getByLabel("Mapa insertado")
      .fill(
        '<iframe src="' +
          embed +
          '" width="600" height="450" loading="lazy"></iframe>',
      );
    await form.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(owner.getByRole("status")).toContainText(
      "guardaron correctamente",
    );
    await owner.reload();
    await expect(form.getByLabel("Mapa insertado")).toHaveValue(embed);
    const mobile = await monitoredContext(browser, {
      ...devices["Pixel 7"],
      baseURL: "http://localhost:8789",
    });
    // Pin rendering belongs to Google's cross-origin document. Exercise our iframe and CSP offline.
    await mobile.route("https://www.google.com/maps**", (route) =>
      route.fulfill({
        contentType: "text/html; charset=utf-8",
        body: "<title>Mapa de prueba</title><p>Ubicación de prueba</p>",
      }),
    );
    try {
      const shop = await mobile.newPage();
      await shop.goto("/contacto");
      await expect(shop.getByTitle("Mapa de la sucursal")).toHaveAttribute(
        "src",
        embed,
      );
      await expect(
        shop
          .frameLocator(".branch-map iframe")
          .getByText("Ubicación de prueba"),
      ).toBeVisible();
      await expect(
        shop.getByRole("link", { name: "Abrir en Google Maps" }),
      ).toHaveAttribute("href", maps);
      expect(
        await shop.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      expect(
        await shop
          .locator(".market-primary")
          .first()
          .evaluate((el) => getComputedStyle(el).backgroundColor),
      ).toBe("rgb(23, 23, 23)");
      await form.getByLabel("Enlace de Google Maps").fill("");
      await form.getByLabel("Mapa insertado").fill("");
      await form.getByRole("button", { name: "Guardar", exact: true }).click();
      await expect(owner.getByRole("status")).toContainText(
        "guardaron correctamente",
      );
      await shop.reload();
      await expect(
        shop.getByTitle("Mapa de la dirección publicada"),
      ).toBeVisible();
      await expect(
        shop.getByRole("link", { name: "Abrir en Google Maps" }),
      ).toHaveAttribute(
        "href",
        "https://www.google.com/maps/search/?api=1&query=" +
          encodeURIComponent(address),
      );
    } finally {
      await mobile.close();
    }
  });
}
