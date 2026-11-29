import { expect, type Page, type BrowserContext, type Browser, type BrowserContextOptions } from "@playwright/test";
export const ownerEmail = "browser-owner@example.test",
  ownerPassword = "Browser-owner-test-2026";
export const journey = { ownerCookies: [] as Awaited<ReturnType<BrowserContext["cookies"]>>, onlineCode: "", sellerPassword: "Browser-seller-test-2026" };
export const sellerEmail = "browser-seller@example.test";
export const errors: string[] = [];
export async function monitoredContext(
  browser: Browser,
  options: BrowserContextOptions,
) {
  const context = await browser.newContext(options);
  context.on("page", (page) =>
    page.on("pageerror", (error) => errors.push(error.message)),
  );
  return context;
}
export const main = (page: Page) => page.locator("main.main");
export const dialog = (page: Page, name: string) =>
  page.getByRole("dialog", { name, exact: true });
export async function section(page: Page, label: string, heading: string) {
  await page.getByRole("link", { name: label, exact: true }).first().click();
  await expect(
    main(page).getByRole("heading", { name: heading, exact: true }),
  ).toBeVisible();
  await expect(main(page)).not.toContainText("Esta sección no existe.");
}
export async function signIn(
  page: Page,
  email = ownerEmail,
  password = ownerPassword,
  otp = "",
) {
  await page.goto("/admin");
  await page.getByLabel("Correo electrónico", { exact: true }).fill(email);
  await page.getByLabel("Contraseña", { exact: true }).fill(password);
  if (otp)
    await page.getByLabel("Código de dos factores (si está activo)").fill(otp);
  await page
    .getByRole("button", { name: "Iniciar sesión", exact: true })
    .click();
  await expect(page.locator(".sidebar")).toBeVisible();
}
export async function closeDialog(page: Page, name: string) {
  await dialog(page, name)
    .getByRole("button", { name: "Cerrar", exact: true })
    .click();
  await expect(dialog(page, name)).not.toBeVisible();
}
export async function transition(
  page: Page,
  parentName: string,
  action: string,
  title: string,
) {
  await dialog(page, parentName)
    .getByRole("button", { name: action, exact: true })
    .click();
  const modal = dialog(page, title);
  const backInStore = modal.getByRole("checkbox", { name: /productos del reparto/ });
  if (await backInStore.count()) await backInStore.check();
  await modal
    .getByRole("button", { name: "Confirmar cambio", exact: true })
    .click();
  await expect(modal).not.toBeVisible();
}
