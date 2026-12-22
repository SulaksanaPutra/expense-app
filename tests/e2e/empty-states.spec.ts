import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./helpers/error-guard";
import {
  deleteSupabaseAuthUser,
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

test.describe("Issue #261 — Fresh User Empty-States E2E (Desktop & Mobile)", () => {
  test.beforeAll(() => {
    fs.mkdirSync(resolveScreenshotDir(), { recursive: true });
  });

  test("renders clean empty states across Dashboard, Notifications, Expenses, Split Groups, Reports, and Settings with zero overflow and zero runtime errors", async ({
    page,
    errorGuard,
  }, testInfo) => {
    test.setTimeout(90_000);

    const isMobile = testInfo.project.name.includes("mobile");
    const screenshotDir = resolveScreenshotDir();

    const { userId, isFreshAdminUser } = await authenticateE2EUser(
      page,
      "fresh-empty",
    );
    await suppressOnboarding(page, userId);
    try {
      // Mock canonical 200 empty responses matching backend controller DTOs so
      // empty-state UI can be verified against any seeded account without touching the DB.
      const json200 = (payload: unknown) => ({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(payload),
      });
      const emptyPaginationMeta = {
        page: 1,
        pageSize: 20,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      };
      const emptyGroups = json200({ data: [], meta: { totalCount: 0 } });
      const emptyExpenses = json200({
        data: [],
        meta: { pagination: emptyPaginationMeta, totalCount: 0 },
      });
      const emptyNotifications = json200({
        data: [],
        meta: { totalCount: 0, limit: 30, unreadCount: 0 },
      });
      const emptyReportTemplates = json200({
        data: [],
        meta: { pagination: emptyPaginationMeta, totalCount: 0 },
      });
      const emptyHandles = json200({ data: [], meta: { totalCount: 0 } });
      await page.route("**/api/groups**", (route) =>
        route.request().method() === "GET"
          ? route.fulfill(emptyGroups)
          : route.continue(),
      );
      await page.route("**/api/expenses**", (route) =>
        route.request().method() === "GET"
          ? route.fulfill(emptyExpenses)
          : route.continue(),
      );
      await page.route("**/api/notifications**", (route) =>
        route.request().method() === "GET"
          ? route.fulfill(emptyNotifications)
          : route.continue(),
      );
      await page.route("**/api/report-templates**", (route) =>
        route.request().method() === "GET"
          ? route.fulfill(emptyReportTemplates)
          : route.continue(),
      );
      await page.route("**/api/settings/handles**", (route) =>
        route.request().method() === "GET"
          ? route.fulfill(emptyHandles)
          : route.continue(),
      );

      // 1. Dashboard Overview empty state
      await page.goto("/dashboard", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { name: "Dashboard Overview" }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page, "dashboard-empty");

      if (isMobile) {
        await expect(
          page.getByText("Nothing to settle").locator("visible=true").first(),
        ).toBeVisible();
        await expect(
          page
            .getByText("Create or join a split group to track peer balances.")
            .locator("visible=true")
            .first(),
        ).toBeVisible();
        await expect(
          page
            .getByText("No shared transactions in this period")
            .locator("visible=true")
            .first(),
        ).toBeVisible();
        await page.screenshot({
          path: path.join(screenshotDir, "issue-261-mobile.png"),
          fullPage: true,
        });
      } else {
        await expect(
          page.getByText("Nothing to settle").locator("visible=true").first(),
        ).toBeVisible();
        await expect(
          page
            .getByText(/No expenses logged in/i)
            .locator("visible=true")
            .first(),
        ).toBeVisible();
        await expect(
          page
            .getByText("Create or join a split group to track peer balances.")
            .locator("visible=true")
            .first(),
        ).toBeVisible();
        await expect(
          page
            .getByText("No shared transactions in this period")
            .locator("visible=true")
            .first(),
        ).toBeVisible();
        await page.screenshot({
          path: path.join(screenshotDir, "issue-261-desktop.png"),
          fullPage: true,
        });
      }

      // 2. TopBar Notifications popover empty state
      await page.getByRole("button", { name: /Notifications/i }).click();
      const notificationsPopover = page.locator(
        "#topbar-notifications-popover",
      );
      await expect(notificationsPopover).toBeVisible();
      await assertNoHorizontalOverflow(page, "notifications-empty");
      await page.keyboard.press("Escape");

      // 3. Expenses Ledger empty state
      await page.goto("/expenses", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", {
          name: isMobile ? "Expenses" : "Expenses Ledger",
          exact: true,
        }),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page, "expenses-empty");
      if (isMobile) {
        await expect(page.getByText("No expenses in this cycle")).toBeVisible();
        await expect(
          page.getByText(/Create or join a split group first/i),
        ).toBeVisible();
      }

      // 4. Split Groups empty state (Active & Archived)
      await page.goto("/split-groups", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { name: "Split Groups", exact: true }),
      ).toBeVisible();
      await expect(
        page
          .getByText("No active split groups yet")
          .locator("visible=true")
          .first(),
      ).toBeVisible();
      if (isMobile) {
        await expect(
          page.locator("#mobile-split-groups-empty-create-btn"),
        ).toBeVisible();
      } else {
        await expect(
          page.locator("#split-groups-empty-create-btn"),
        ).toBeVisible();
      }
      await assertNoHorizontalOverflow(page, "split-groups-empty");

      // 5. Reports Gallery empty state
      await page.goto("/reports", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { name: "Reports", exact: true }),
      ).toBeVisible();
      await expect(page.getByTestId("reports-empty-state")).toBeVisible();
      await expect(
        page.getByText("No saved report templates yet"),
      ).toBeVisible();
      await expect(
        page.getByTestId("reports-empty-quick-chat-btn"),
      ).toBeVisible();
      await expect(page.getByTestId("reports-empty-create-btn")).toBeVisible();
      await assertNoHorizontalOverflow(page, "reports-empty");

      // 6. Settings empty state (no settlement handles)
      await page.goto("/settings", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { name: "Settings", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByText("SETTLEMENT HANDLES").locator("visible=true").first(),
      ).toBeVisible();
      await assertNoHorizontalOverflow(page, "settings-empty");

      errorGuard.assertNoErrors();
    } finally {
      if (isFreshAdminUser) {
        await deleteSupabaseAuthUser(userId);
      }
    }
  });
});
