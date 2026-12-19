import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./helpers/error-guard";
import {
  DEMO_USER_EMAIL,
  createGroupViaApi,
  deleteGroupViaApi,
  getCurrentUser,
  authenticateE2EUser,
  suppressOnboarding,
} from "./helpers/demo-auth";

function resolveScreenshotDir(): string {
  return path.resolve(process.cwd(), ".verification", "screenshots");
}

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

test.describe("Issue #106 — Static App Shell v2 Smoke & Responsive Check", () => {
  test.beforeAll(() => {
    fs.mkdirSync(resolveScreenshotDir(), { recursive: true });
  });

  test("renders App Shell v2 on desktop (1280x800) and mobile (375x812) with Notifications popover, Account menu, and zero horizontal overflow", async ({
    page,
    errorGuard,
  }, testInfo) => {
    test.setTimeout(90_000);

    const isMobile = testInfo.project.name.includes("mobile");
    const screenshotDir = resolveScreenshotDir();

    const { userId } = await authenticateE2EUser(page, "seeded");
    const currentUser = await getCurrentUser(page);
    await suppressOnboarding(page, userId);

    const group = await createGroupViaApi(page, {
      name: `E2E 106 Shell ${Date.now()}`,
      operationalBudgetCents: 300000,
    });

    try {
      await page.goto("/dashboard", { waitUntil: "networkidle" });
      await assertNoHorizontalOverflow(page);

      // Zero LiveSyncPill or SHARED badge anywhere
      await expect(page.getByText("Live Sync")).toHaveCount(0);
      await expect(page.getByText("SHARED", { exact: true })).toHaveCount(0);

      if (!isMobile) {
        const sidebar = page.getByTestId("desktop-sidebar");
        await expect(sidebar).toBeVisible();
        await expect(sidebar.getByText("LedgerSplit")).toBeVisible();
        await expect(
          sidebar.getByText("ACTIVE GROUP", { exact: true }),
        ).toBeVisible();
        await expect(
          sidebar.getByRole("button", { name: "Collapse Sidebar" }),
        ).toBeVisible();

        const bellBtn = page.getByRole("button", { name: /Notifications/i });
        await bellBtn.click();
        const popover = page.locator("#topbar-notifications-popover");
        await expect(popover).toBeVisible();
        await expect(
          popover.getByRole("tab", { name: /Unread/i }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);

        await page.screenshot({
          path: path.join(screenshotDir, "issue-106-desktop.png"),
          fullPage: false,
        });

        await page.keyboard.press("Escape");
        const accountBtn = page.getByRole("button", {
          name: "User profile menu",
        });
        await accountBtn.click();
        const accountMenu = page.getByRole("menu", {
          name: "User account menu",
        });
        await expect(accountMenu).toBeVisible();
        if (currentUser.name) {
          await expect(accountMenu.getByText(currentUser.name)).toBeVisible();
        }
        await expect(
          accountMenu.getByText(currentUser.email || DEMO_USER_EMAIL),
        ).toBeVisible();
        await expect(accountMenu.getByText("Display Currency")).toBeVisible();
        await expect(
          accountMenu.getByRole("menuitem", { name: "Settings" }),
        ).toBeVisible();
        await expect(
          accountMenu.getByRole("menuitem", { name: /Keyboard Shortcuts/i }),
        ).toBeVisible();
        await expect(
          accountMenu.getByRole("menuitem", { name: /Export Monthly Ledger/i }),
        ).toBeVisible();
        await expect(
          accountMenu.getByRole("menuitem", { name: "Sign Out" }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);
      } else {
        await expect(page.getByTestId("desktop-sidebar")).toBeHidden();
        const menuBtn = page.getByRole("button", { name: /Open navigation/i });
        await expect(menuBtn).toBeVisible();
        await assertNoHorizontalOverflow(page);

        await page.screenshot({
          path: path.join(screenshotDir, "issue-106-mobile.png"),
          fullPage: false,
        });

        await menuBtn.click();
        const drawer = page.getByRole("dialog", { name: "Mobile navigation" });
        await expect(drawer).toBeVisible();
        await expect(
          drawer.getByText("ACTIVE GROUP", { exact: true }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);
        await drawer
          .getByRole("button", { name: "Close navigation menu" })
          .click();
        await expect(drawer).toHaveCount(0);

        await page.getByRole("button", { name: /Notifications/i }).click();
        await expect(
          page.locator("#topbar-notifications-popover"),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);
        await page.keyboard.press("Escape");

        await page.getByRole("button", { name: "User profile menu" }).click();
        await expect(
          page.getByRole("menu", { name: "User account menu" }),
        ).toBeVisible();
        await assertNoHorizontalOverflow(page);
      }

      errorGuard.assertNoErrors();
    } finally {
      await deleteGroupViaApi(page, group.id);
    }
  });
});
