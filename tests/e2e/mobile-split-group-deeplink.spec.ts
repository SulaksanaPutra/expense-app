import { expect, test } from "./helpers/error-guard";
import { authenticateE2EUser, suppressOnboarding } from "./helpers/demo-auth";

const SEEDED_GROUP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test.describe("Mobile Split Groups deep-link & Reports AI visibility regression", () => {
  test("opens mobile group detail directly when navigating to /split-groups?group=<id> and returns cleanly to list", async ({
    page,
    errorGuard,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    // 1. Deep-linking to /split-groups?group=<id> renders the page and opens mobile detail immediately.
    await page.goto(`/split-groups?group=${SEEDED_GROUP_ID}`, {
      waitUntil: "domcontentloaded",
    });
    await expect(page.locator("#split-groups-page")).toBeVisible();

    if (isMobile) {
      await expect(page.locator("#mobile-group-detail-section")).toBeVisible();
      await expect(
        page.locator("#mobile-group-detail-invite-btn"),
      ).toBeVisible();
      await expect(
        page.getByRole("button", { name: /Mark Settled|Pay/i }).first(),
      ).toBeVisible();

      // 2. Tapping All Groups returns cleanly to the list view.
      await page.locator("#mobile-split-groups-back-btn").click();
      await expect(page.locator("#mobile-group-detail-section")).toHaveCount(0);
      await expect(
        page.locator("#mobile-split-groups-create-btn"),
      ).toBeVisible();

      // 3. Plain /split-groups stays in clean list view without inline detail dump.
      await page.goto("/split-groups", { waitUntil: "domcontentloaded" });
      await expect(
        page.locator("#mobile-split-groups-create-btn"),
      ).toBeVisible();
      await expect(page.locator("#mobile-group-detail-section")).toHaveCount(0);
    }

    errorGuard.assertNoErrors();
  });

  test("hides AI report creation controls on mobile /reports while keeping them visible on desktop", async ({
    page,
    errorGuard,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    await page.goto("/reports", { waitUntil: "domcontentloaded" });
    await expect(
      page.getByRole("heading", { name: "Reports", exact: true }),
    ).toBeVisible();

    if (isMobile) {
      await expect(page.locator("#reports-quick-chat-btn")).toBeHidden();
      await expect(page.locator("#reports-create-new-btn")).toBeHidden();
    } else {
      await expect(page.locator("#reports-quick-chat-btn")).toBeVisible();
      await expect(page.locator("#reports-create-new-btn")).toBeVisible();
    }

    errorGuard.assertNoErrors();
  });
});
