import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./helpers/error-guard";
import {
  createGroupViaApi,
  deleteGroupViaApi,
  authenticateE2EUser,
  suppressOnboarding,
} from "./helpers/demo-auth";

function resolveScreenshotDir(): string {
  return path.resolve(process.cwd(), ".verification", "screenshots");
}

async function assertNoHorizontalOverflow(page: Page, routeLabel: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${routeLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe("Issue #119 — Cross-spec v2 E2E regression suite (desktop & mobile)", () => {
  const createdGroupIds: string[] = [];

  test.beforeAll(() => {
    fs.mkdirSync(resolveScreenshotDir(), { recursive: true });
  });

  test.afterAll(async ({ browser }) => {
    if (createdGroupIds.length === 0) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    await authenticateE2EUser(page, "seeded");
    for (const gid of createdGroupIds) {
      await deleteGroupViaApi(page, gid);
    }
    await context.close();
  });

  test("verifies cross-route App Shell state and zero horizontal overflow on dashboard, expenses, split-groups, and settings", async ({
    page,
    errorGuard,
  }, testInfo) => {
    test.setTimeout(150_000);

    const isMobile = testInfo.project.name.includes("mobile");
    const screenshotDir = resolveScreenshotDir();
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    const group = await createGroupViaApi(page, {
      name: `E2E Regression ${Date.now()}`,
      baseCurrency: "USD",
    });
    createdGroupIds.push(group.id);

    // 1. Dashboard Overview
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Dashboard Overview", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, "dashboard-all-groups");
    await expect(page.getByText("Live Sync")).toHaveCount(0);
    await expect(page.getByText("SHARED", { exact: true })).toHaveCount(0);

    await page.screenshot({
      path: path.join(
        screenshotDir,
        `v2-regression-dashboard-${isMobile ? "mobile" : "desktop"}.png`,
      ),
      fullPage: false,
    });

    // 2. Expenses Ledger
    await page.goto(`/expenses?group=${group.id}`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", {
        name: isMobile ? "Expenses" : "Expenses Ledger",
        exact: true,
      }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, "expenses-ledger");

    // 3. Split Groups
    await page.goto(`/split-groups?group=${group.id}`, {
      waitUntil: "networkidle",
    });
    await expect(
      page.getByRole("heading", { name: "Split Groups", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, "split-groups");

    // 4. Settings
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await assertNoHorizontalOverflow(page, "settings");

    errorGuard.assertNoErrors();
  });
});
