// verifications/tier1/a11y/playwright.a11y.config.ts
// Protected Tier 1 Playwright configuration for deterministic accessibility and mobile geometry checks.

import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [
    ["list"],
    [
      "html",
      {
        outputFolder: "../../../playwright-report/tier1-a11y",
        open: "never",
      },
    ],
  ],
  use: {
    baseURL:
      process.env.A11Y_BASE_URL ??
      process.env.E2E_BASE_URL ??
      "http://127.0.0.1:3000",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      testIgnore: /mobile-layout-geometry\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 390, height: 844 },
      },
    },
    {
      name: "mobile-375x812",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 375, height: 812 },
      },
    },
  ],
});
