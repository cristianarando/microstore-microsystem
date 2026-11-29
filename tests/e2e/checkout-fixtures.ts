import { expect, type Page } from "@playwright/test";
import { dialog } from "./fixtures";

export const origin = "http://localhost:8789";

export async function setupRecord(actor: Page, path: string, data: unknown) {
  const response = await actor.request.post("/api/v1/admin/" + path, {
    headers: { Origin: origin, "Idempotency-Key": crypto.randomUUID() },
    data,
  });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

export async function getRecords(actor: Page, path: string) {
  const response = await actor.request.get("/api/v1/admin/" + path);
  expect(response.ok()).toBe(true);
  return response.json();
}

export async function prepareBag(shop: Page, name: string) {
  await shop.goto("/catalogo?q=" + encodeURIComponent(name));
  await shop.locator(".market-card").filter({ hasText: name }).tap();
  await shop.getByRole("button", { name: "50 ml", exact: true }).tap();
  await shop.getByRole("button", { name: "Añadir a mi bolsa" }).tap();
  await shop.getByRole("link", { name: "Ver mi bolsa" }).tap();
  await shop.getByLabel("Tu nombre", { exact: true }).fill("Cliente de prueba");
  await shop.getByLabel("Celular boliviano").fill("71122334");
  await shop.getByRole("checkbox", { name: /Acepto/ }).check();
  const submit = shop.getByRole("button", { name: "Registrar y solicitar por WhatsApp" });
  await expect(submit).toBeEnabled();
  return submit;
}

export async function prepareCharge(seller: Page, sku: string) {
  await seller.goto("/pos");
  await expect(seller.locator(".pos-product").first()).toBeVisible();
  await seller.getByPlaceholder(/Buscar nombre, SKU/).fill(sku);
  await expect(seller.locator(".pos-product")).toHaveCount(1);
  await seller.locator(".pos-product").click();
  await seller.locator(".pos-cart").getByRole("button", { name: /^Cobrar/ }).click();
  const modal = dialog(seller, "Cobrar y finalizar");
  await modal.getByLabel("Efectivo recibido").fill("21");
  return modal.getByRole("button", { name: "Cobrar y finalizar" });
}
