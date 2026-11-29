import { chromium, expect } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";

// Run against the public origin of an already deployed store.
const url = process.argv[2];
if (!url) throw new Error("Usage: node scripts/check-publication.mjs https://store.example");
const origin = new URL(url).origin;
let browser;
try {
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : !process.env.CI && existsSync("/usr/bin/chromium")
        ? { executablePath: "/usr/bin/chromium" }
        : {}),
  });
  const context = await browser.newContext({
    baseURL: origin,
    serviceWorkers: "block",
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const html = await readFile("dist/client/index.html", "utf8");
  const assets = [...html.matchAll(/(?:src|href)="([^\"]+\.(?:js|css))"/g)].map(
    (match) => match[1],
  );
  const responseChecks = assets.map((asset) =>
    page.waitForResponse((response) => response.url() === origin + asset),
  );
  await page.goto("/admin/productos");
  await expect(
    page.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
  ).toBeVisible();
  const assetChecks = [];
  for (const response of await Promise.all(responseChecks)) {
    expect(response.status()).toBe(200);
    const pathname = new URL(response.url()).pathname;
    const expected = createHash("sha256")
      .update(await readFile("dist/client" + pathname))
      .digest("hex");
    expect(
      createHash("sha256")
        .update(await response.body())
        .digest("hex"),
    ).toBe(expected);
    assetChecks.push({ pathname, sha256: expected, status: response.status() });
  }
  for (const route of ["/admin", "/admin/configuracion", "/pos"]) {
    await page.goto(route);
    await expect(
      page.getByRole("heading", { name: "Qué bueno verte de nuevo" }),
    ).toBeVisible();
    await expect(
      page.getByText("Esta sección no existe.", { exact: true }),
    ).toHaveCount(0);
  }
  await mkdir("outputs", { recursive: true });
  await page.screenshot({ path: "outputs/deployed-login.png", fullPage: true });
  await page.goto("/catalogo");
  await expect(
    page.getByRole("heading", { name: "Catálogo", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText("Esta sección no existe.", { exact: true }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
  await writeFile(
    "outputs/deployed-browser.json",
    JSON.stringify(
      {
        origin,
        checkedAt: new Date().toISOString(),
        assetChecks,
        uncaughtErrors: errors,
        checks: [
          "Unauthenticated protected deep links show login",
          "Published JavaScript and CSS match the tested build byte for byte",
          "Public catalog renders",
        ],
      },
      null,
      2,
    ),
  );
  console.log(
    "Published browser check passed: tested build assets, protected deep links and catalog; no merchant writes.",
  );
} finally {
  await browser?.close();
}
