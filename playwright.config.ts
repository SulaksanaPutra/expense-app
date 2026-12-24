import fs from "node:fs";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

function loadEnvLocal(): void {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const rawLine of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    if (!key || process.env[key] !== undefined) continue;
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

const isMockMode = process.env.E2E_MOCK_SUPABASE === "true";
const includeExplorer = process.env.EXPLORER_ENABLED === "true";
if (!isMockMode) {
  loadEnvLocal();
}
const defaultPort = isMockMode ? 3101 : 3100;
const defaultBaseUrl = `http://127.0.0.1:${defaultPort}`;
const resolvedBaseUrl = process.env.E2E_BASE_URL || defaultBaseUrl;
if (!process.env.E2E_BASE_URL) {
  process.env.E2E_BASE_URL = resolvedBaseUrl;
}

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
    baseURL: resolvedBaseUrl,
    trace: "retain-on-failure",
    video: process.env.CI ? "retain-on-failure" : "on",
  },
  projects: [
    {
      name: "desktop-chromium",
      testIgnore: includeExplorer
        ? [/mobile-views\.spec\.ts/]
        : [/mobile-views\.spec\.ts/, /explorer\//],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1280, height: 800 },
      },
    },
    {
      name: "mobile-chromium",
      testIgnore: includeExplorer ? [] : [/explorer\//],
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
          E2E_MOCK_SUPABASE: isMockMode ? "true" : "false",
        },
      },
});
