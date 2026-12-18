import { defineConfig, devices } from "@playwright/test";

const isMockMode = process.env.E2E_MOCK_SUPABASE === "true";
const defaultPort = isMockMode ? 3101 : 3100;
const defaultBaseUrl = `http://127.0.0.1:${defaultPort}`;

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: process.env.CI
    ? [
        ["list"],
        ["html", { outputFolder: "playwright-report/e2e", open: "never" }],
      ]
    : "list",
  timeout: 60_000,
  use: {
    baseURL: process.env.E2E_BASE_URL || defaultBaseUrl,
    trace: "retain-on-failure",
    video: process.env.CI ? "retain-on-failure" : "on",
  },
  projects: [
    {
      name: "desktop-chromium",
      testIgnore: /mobile-views\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 5"],
        viewport: { width: 375, height: 812 },
      },
    },
  ],
  webServer: process.env.E2E_SKIP_WEBSERVER
    ? undefined
    : {
        command: `npx next dev --port ${defaultPort} --hostname 127.0.0.1`,
        url: `${defaultBaseUrl}/login`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
        env: {
          ...process.env,
          LEDGERSPLIT_DEMO_MODE: "true",
          E2E_MOCK_SUPABASE: isMockMode ? "true" : "false",
        },
      },
});
