import { expect, test } from "@playwright/test";
import { dialog } from "./fixtures";

export function registerConfigurableProducts() {
  test("CSV groups perfume sizes with their own SKU, price and stock", async ({
    page,
  }) => {
    await page.goto("/admin/productos");
    await page.getByRole("button", { name: "Importar CSV" }).click();
    const importer = dialog(page, "Importar productos desde CSV");
    await importer.getByLabel("Archivo CSV").setInputFiles({
      name: "perfumes.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        [
          "product_group,name,sku,opcion:Contenido,price,initial_stock",
          "iris,Perfume Iris,QA-IRIS-30,30 ml,90,4",
          "iris,Perfume Iris,QA-IRIS-50,50 ml,120,0",
        ].join("\n"),
      ),
    });
    await importer
      .getByRole("button", { name: "Importar 1 producto", exact: true })
      .click();
    await expect(importer).not.toBeVisible();
    await page.goto("/catalogo?q=perfume+iris");
    await expect(page.locator(".market-card")).toHaveCount(1);
    await page.locator(".market-card").click();
    await page
      .getByRole("button", { name: "50 ml · Agotado", exact: true })
      .click();
    await expect(page.locator(".detail-price")).toContainText("120,00");
    await expect(
      page.getByRole("button", { name: "Añadir a mi bolsa" }),
    ).toBeDisabled();
    await page.getByRole("button", { name: "30 ml", exact: true }).click();
    await expect(
      page.getByRole("spinbutton", { name: "Cantidad a añadir" }),
    ).toHaveAttribute("max", "4");
  });
  test("a merchant builds combinations and the shopper filters and buys an actual configuration", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/admin/productos");
    await page
      .getByRole("button", { name: "Nuevo producto", exact: true })
      .click();
    const editor = dialog(page, "Nuevo producto");
    await editor
      .getByLabel("Nombre del producto")
      .fill("Portátil para configuraciones");
    await editor
      .getByText("Generar combinaciones de atributos", { exact: true })
      .click();
    await editor.getByLabel("Punto de partida").selectOption("Tecnología");
    await editor.getByLabel("Prefijo de SKU (opcional)").fill("QA-PC");
    await editor.getByLabel("Precio común en Bs (opcional)").fill("299");
    await editor.getByLabel("Stock inicial por combinación").fill("4");
    await editor.getByRole("button", { name: "Generar 4 variantes" }).click();
    const rows = editor.locator(".variant-draft");
    await expect(rows).toHaveCount(4);
    expect(await editor.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await rows
      .nth(2)
      .getByRole("button", { name: "Quitar variante del borrador" })
      .click();
    await rows.last().getByLabel("Precio (Bs)", { exact: true }).fill("349");
    await editor.getByRole("button", { name: "Crear producto" }).click();
    await expect(editor).not.toBeVisible();
    const adminRow = page.getByRole("row").filter({ hasText: "QA-PC-04" });
    await adminRow.getByRole("button", { name: "Editar" }).click();
    const edit = dialog(page, "Editar producto");
    await expect(
      edit.getByLabel("Atributo", { exact: true }).first(),
    ).toHaveValue("RAM");
    await edit.getByRole("button", { name: "Guardar", exact: true }).click();
    await expect(edit).not.toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/catalogo/filtros?q=Port%C3%A1til");
    const ram = page.getByRole("group", {name:"RAM",exact:true});
    await ram.getByLabel("8 GB").check();
    await ram.getByLabel("16 GB").check();
    await expect(page.getByRole("button",{name:/Aplicar filtros · 1 producto/})).toBeVisible();
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    expect(new URL(page.url()).searchParams.getAll("op.RAM").sort()).toEqual(["16 GB","8 GB"]);
    await expect(page.locator(".market-card")).toContainText("299,00");
    await page.getByRole("button",{name:"Quitar RAM: 8 GB",exact:true}).click();
    await page.getByRole("link",{name:/^Filtros/}).click();
    await ram.getByLabel("8 GB").check();
    await dialog(page,"Filtrar productos").getByRole("button",{name:"Cerrar",exact:true}).click();
    expect(new URL(page.url()).searchParams.getAll("op.RAM")).toEqual(["16 GB"]);
    await page.getByRole("link",{name:/^Filtros/}).click();
    await expect(ram.getByLabel("16 GB")).toBeChecked();
    await page.getByRole("button", { name: "Aplicar filtros" }).click();
    const card = page.locator(".market-card");
    await expect(card).toHaveCount(1);
    await expect(card).toContainText("349,00");
    await card.click();
    await expect(
      page.getByRole("button", { name: "16 GB", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "512 GB", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    const crossButton = page.getByRole("button", { name: "256 GB · En 8 GB", exact: true });
    await expect(crossButton).toBeEnabled();
    await crossButton.click();
    await expect(
      page.getByRole("button", { name: "8 GB", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(
      page.getByRole("button", { name: "256 GB", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("button", { name: "16 GB", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "512 GB", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("spinbutton", { name: "Cantidad a añadir" }).fill("2");
    await page.getByRole("button", { name: "Añadir a mi bolsa" }).click();
    await page.getByRole("link", { name: "Ver mi bolsa" }).click();
    const line = page.locator(".cart-line");
    await expect(line).toContainText("RAM: 16 GB · Almacenamiento: 512 GB");
    await expect(line).toContainText("698,00");
    const qty = line.getByRole("spinbutton");
    await qty.fill("5");
    await expect(qty).toHaveAttribute("aria-invalid", "true");
    expect(
      await qty.evaluate((el) =>
        (el as HTMLInputElement).form?.checkValidity(),
      ),
    ).toBe(false);
    await qty.fill("3");
    await expect(line).toContainText("1.047,00");
  });
}
