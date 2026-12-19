// verifications/tier1/perf/playwright.network-n-plus-one.config.ts
// Protected Tier 1 Playwright configuration for page-load network N+1 & duplicate request audits.

import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [
    ["list"],
    [
      "html",
      {
        outputFolder: "../../../playwright-report/tier1-network-n-plus-one",
        open: "never",
      },
    ],
  ],
  use: {
    baseURL:
      process.env.PERF_BASE_URL ??
      process.env.A11Y_BASE_URL ??
      process.env.E2E_BASE_URL ??
      "http://127.0.0.1:3000",
    storageState: process.env.PLAYWRIGHT_STORAGE_STATE || undefined,
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
  ],
});
