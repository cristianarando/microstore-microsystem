import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  timeout: 180000,
  expect: { timeout: 12000 },
  retries: 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "outputs/browser-report", open: "never" }],
    ["json", { outputFile: "outputs/browser-results.json" }],
  ],
  outputDir: "outputs/browser-artifacts",
  use: {
    actionTimeout: 15000,
    baseURL: "http://localhost:8789",
    ignoreHTTPSErrors: true,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : !process.env.CI && existsSync("/usr/bin/chromium")
        ? { executablePath: "/usr/bin/chromium" }
        : {},
  },
  webServer: {
    command: "node scripts/e2e-server.mjs",
    url: "http://localhost:8789/api/v1/health",
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 60000,
  },
});
