import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./helpers/error-guard";
import {
  authenticateContextAsUser,
  cleanupE2EGroupsForUser,
  createAdminSupabase,
  deleteE2EUsersById,
  ensureE2EUser,
} from "./helpers/supabase-auth";

const RUN_ID = Date.now();
const E2E_EMAIL = `e2e-261-empty-${RUN_ID}@ledgersplit.test`;
const E2E_NAME = "Casey Empty";

function resolveScreenshotDir(): string {
  const repoRoot = path.resolve(process.cwd(), "..", "..");
  if (fs.existsSync(path.join(repoRoot, ".verification"))) {
    return path.join(repoRoot, ".verification", "screenshots");
  }
  return path.resolve(process.cwd(), ".verification", "screenshots");
}

async function suppressOnboarding(page: Page, userId: string) {
  await page.addInitScript((uid) => {
    window.localStorage.setItem(
      `ledgersplit:onboarding:v2:${uid}`,
      JSON.stringify({
        seenScopes: {
          dashboard: true,
          expenses: true,
          "split-groups": true,
          settings: true,
        },
      }),
    );
  }, userId);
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
  let userId = "";

  test.beforeAll(async () => {
    fs.mkdirSync(resolveScreenshotDir(), { recursive: true });
    const user = await ensureE2EUser(E2E_EMAIL, E2E_NAME);
    userId = user.id;
    const admin = createAdminSupabase();
    await cleanupE2EGroupsForUser(userId);
    await admin.from("group_members").delete().eq("user_id", userId);
    await admin.from("notifications").delete().eq("user_id", userId);
    await admin.from("settlement_handles").delete().eq("user_id", userId);
    await admin.from("report_templates").delete().eq("user_id", userId);
  });

  test.afterAll(async () => {
    if (userId) {
      const admin = createAdminSupabase();
      await cleanupE2EGroupsForUser(userId);
      await admin.from("group_members").delete().eq("user_id", userId);
      await admin.from("report_templates").delete().eq("user_id", userId);
      await deleteE2EUsersById([userId]);
    }
  });

  test("renders clean empty states across Dashboard, Notifications, Expenses, Split Groups, Reports, and Settings with zero overflow and zero runtime errors", async ({
    page,
    context,
    baseURL,
    errorGuard,
  }, testInfo) => {
    test.setTimeout(90_000);

    const isMobile = testInfo.project.name.includes("mobile");
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    const screenshotDir = resolveScreenshotDir();

    await authenticateContextAsUser(context, resolvedBaseUrl, E2E_EMAIL);
    await suppressOnboarding(page, userId);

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
        page.getByText(/No expenses logged in/i).locator("visible=true").first(),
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
    const notificationsPopover = page.locator("#topbar-notifications-popover");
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
    await expect(page.getByTestId("reports-empty-quick-chat-btn")).toBeVisible();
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
  });
});
