import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./helpers/error-guard";
import {
  createExpenseViaApi,
  createGroupViaApi,
  deleteGroupViaApi,
  getCurrentUser,
  loginAsDemo,
  suppressOnboarding,
} from "./helpers/demo-auth";

function resolveScreenshotDir(): string {
  return path.resolve(process.cwd(), ".verification", "screenshots");
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow on ${label}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe("LedgerSplit Mobile UI — 4 Screens, Navigation & Visual Parity (375x812)", () => {
  const createdGroupIds: string[] = [];

  test.beforeAll(() => {
    fs.mkdirSync(resolveScreenshotDir(), { recursive: true });
  });

  test.afterAll(async ({ browser }) => {
    if (createdGroupIds.length === 0) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    await loginAsDemo(page);
    for (const gid of createdGroupIds) {
      await deleteGroupViaApi(page, gid);
    }
    await context.close();
  });

  test("renders all 4 mobile views, interactive flows, bottom nav, and captures live 375x812 screenshots", async ({
    page,
    errorGuard,
  }, testInfo) => {
    test.skip(
      !testInfo.project.name.includes("mobile"),
      "Mobile-specific E2E suite runs under mobile-chromium (375x812)",
    );
    test.setTimeout(120_000);

    const screenshotDir = resolveScreenshotDir();
    const userId = await loginAsDemo(page);
    const currentUser = await getCurrentUser(page);
    await suppressOnboarding(page, userId);

    const listRes = await page.request.get("/api/groups");
    let aptGroupId = "";
    let baliGroupId = "";
    if (listRes.ok()) {
      const json = (await listRes.json().catch(() => null)) as
        | { groups?: Array<{ id: string; name: string }>; data?: Array<{ id: string; name: string }> }
        | null;
      const groups = json?.groups ?? json?.data ?? [];
      const existingApt = groups.find((g: { id: string; name: string }) =>
        g.name.includes("Apartment 4B"),
      );
      const existingBali = groups.find((g: { id: string; name: string }) =>
        g.name.includes("Bali"),
      );
      if (existingApt) aptGroupId = existingApt.id;
      if (existingBali) baliGroupId = existingBali.id;
    }
    let createdAptGroup = false;
    if (!aptGroupId) {
      const grp = await createGroupViaApi(page, {
        name: `Apartment 4B Shared ${Date.now()}`,
        operationalBudgetCents: 300000,
      });
      aptGroupId = grp.id;
      createdGroupIds.push(grp.id);
      createdAptGroup = true;
    }
    if (createdAptGroup) {
      await createExpenseViaApi(page, {
        groupId: aptGroupId,
        description: "Trader Joe's Provisions",
        category: "Groceries",
        expenseDate: "2026-11-10",
        amountCents: 8450,
        currency: "USD",
      });
      await createExpenseViaApi(page, {
        groupId: aptGroupId,
        description: "ConEdison High-Speed Fiber",
        category: "Housing & Utilities",
        expenseDate: "2026-11-12",
        amountCents: 11200,
        currency: "USD",
      });
    }
    if (!baliGroupId) {
      const grp = await createGroupViaApi(page, {
        name: `Bali Trip ${Date.now()}`,
        groupType: "TRIP",
        category: "TRIP",
        baseCurrency: "USD",
      });
      baliGroupId = grp.id;
      createdGroupIds.push(grp.id);
    }

    // -----------------------------------------------------------------------
    // 1. Mobile Dashboard Overview
    // -----------------------------------------------------------------------
    await page.goto(`/dashboard?group=${aptGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await assertNoHorizontalOverflow(page, "mobile-dashboard");

    const bottomNav = page.getByRole("navigation", {
      name: "Mobile primary navigation",
    });
    await expect(bottomNav).toBeVisible();
    await expect(page.getByTestId("kpi-net-settlement-balance")).toBeVisible();
    await expect(page.getByTestId("mobile-settle-now-btn")).toBeVisible();
    await expect(page.getByTestId("mobile-export-csv-btn")).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-dashboard-live.png"),
      fullPage: true,
    });

    // Cycle KPI carousel via Next KPI button
    await page.getByTestId("mobile-next-kpi-btn").first().click();
    await expect(page.getByTestId("kpi-total-spent")).toBeVisible();

    // Switch Segmented Insights Card to Categories tab
    await page.getByRole("tab", { name: /^Categories/i }).click();
    await expect(page.getByTestId("category-breakdown-card")).toBeVisible();

    // Open Add Expense modal via center bottom-nav + Add button
    await bottomNav.getByRole("button", { name: "Add Expense" }).click();
    const addDialog = page.getByRole("dialog", { name: "Add Expense" });
    await expect(addDialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(addDialog).toHaveCount(0);

    // -----------------------------------------------------------------------
    // 2. Mobile Expenses Ledger
    // -----------------------------------------------------------------------
    await bottomNav.getByRole("link", { name: "Expenses" }).click();
    await page.waitForURL(/\/expenses/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow(page, "mobile-expenses");

    await expect(page.getByText("Trader Joe's Provisions")).toBeVisible();
    await expect(page.getByText("ConEdison High-Speed Fiber")).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-expenses-live.png"),
      fullPage: true,
    });

    // Test Category Filter chip
    await page.getByRole("button", { name: "Groceries", exact: true }).click();
    await expect(page.getByText("Trader Joe's Provisions")).toBeVisible();
    await expect(page.getByText("ConEdison High-Speed Fiber")).toHaveCount(0);

    // Test Filter sheet dialog
    await page.getByRole("button", { name: /^Filter/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");

    // -----------------------------------------------------------------------
    // 3. Mobile Split Groups
    // -----------------------------------------------------------------------
    await bottomNav.getByRole("link", { name: "Groups" }).click();
    await page.waitForURL(/\/split-groups/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow(page, "mobile-split-groups");

    await expect(
      page.getByRole("heading", { name: "Split Groups", exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId(`mobile-group-card-${aptGroupId}`)).toBeVisible();
    await expect(page.getByTestId(`mobile-group-card-${baliGroupId}`)).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-split-groups-live.png"),
      fullPage: true,
    });

    // Switch detail view to Rules & Invite tab
    await page.getByRole("tab", { name: /Rules & Invite/i }).click();
    await assertNoHorizontalOverflow(page, "mobile-split-groups-rules");

    // -----------------------------------------------------------------------
    // 4. Mobile Settings
    // -----------------------------------------------------------------------
    await bottomNav.getByRole("link", { name: "Settings" }).click();
    await page.waitForURL(/\/settings/, { timeout: 15_000 });
    await page.waitForLoadState("networkidle");
    await assertNoHorizontalOverflow(page, "mobile-settings");

    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    if (currentUser.name) {
      await expect(page.getByText(currentUser.name)).toBeVisible();
    } else if (currentUser.email) {
      await expect(page.getByText(currentUser.email)).toBeVisible();
    }
    await expect(page.getByText("SPLIT PREFERENCES")).toBeVisible();
    await expect(page.getByText("SETTLEMENT HANDLES")).toBeVisible();
    await expect(page.getByText("NOTIFICATIONS")).toBeVisible();

    await page.screenshot({
      path: path.join(screenshotDir, "mobile-settings-live.png"),
      fullPage: true,
    });

    errorGuard.assertNoErrors();
  });
});
