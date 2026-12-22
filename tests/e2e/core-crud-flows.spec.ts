import { expect, test, type Page } from "./helpers/error-guard";
import {
  DEMO_USER_EMAIL,
  authenticateE2EUser,
  deleteGroupViaApi,
  suppressOnboarding,
} from "./helpers/demo-auth";

const SEEDED_GROUP_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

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

test.describe("FE-W34-05 — Core CRUD Modals, Global Search, and Settings UI E2E", () => {
  test("creates an expense via Add Expense modal, verifies it in the ledger, and opens the inspect detail modal", async ({
    page,
    errorGuard,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    errorGuard.allow404Url(/\/api\/groups\/[^/]+\/cycle-summaries\?/);
    errorGuard.allow404Url(/\/api\/expenses\/[^/]+\/adjustments\?/);
    errorGuard.allow404Url(/\/api\/expenses\/[^/]+\/revisions\?/);
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    const description = `E2E Coffee ${Date.now()}`;
    let createdExpenseId = "";

    try {
      await page.goto(`/expenses?group=${SEEDED_GROUP_ID}`, {
        waitUntil: "networkidle",
      });
      await assertNoHorizontalOverflow(page, "expenses-before-add");

      const addTrigger = isMobile
        ? page.locator("#mobile-bottom-nav-add-expense-button")
        : page.locator("#topbar-add-expense-button");
      await expect(addTrigger).toBeVisible();
      await addTrigger.click();

      const modal = page.locator("dialog#add-edit-expense-dialog[open]");
      await expect(modal).toBeVisible();

      await page.locator("#expense-modal-description-input").fill(description);
      await page.locator("#expense-modal-amount-input").fill("24.50");

      // Pick a category via the custom Select listbox.
      const categorySelect = page.locator("#expense-modal-category-select");
      await categorySelect.click();
      await page.getByRole("option", { name: "Dining" }).click();

      const createResponsePromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().includes("/api/expenses") &&
          !res.url().includes("/revisions") &&
          !res.url().includes("/adjustments"),
      );

      await page.locator("#expense-modal-submit-btn").click();
      const createRes = await createResponsePromise;
      expect(createRes.status()).toBe(201);
      const createBody = (await createRes.json().catch(() => ({}))) as {
        id?: string;
        data?: { id?: string };
      };
      createdExpenseId = createBody.data?.id ?? createBody.id ?? "";
      expect(createdExpenseId).not.toBe("");

      await expect(modal).toBeHidden();

      // Verify the newly created expense appears in the ledger UI.
      const expenseEntry = isMobile
        ? page.getByTestId(`expense-mobile-card-${createdExpenseId}`)
        : page.getByTestId(`expense-row-${createdExpenseId}`);
      await expect(expenseEntry).toContainText(description);
      await expect(expenseEntry).toBeVisible();

      // Open the inspect/detail modal via UI.
      if (isMobile) {
        await page
          .locator(`#expenses-mobile-details-btn-${createdExpenseId}`)
          .click();
        await page.locator("#expenses-mobile-action-view-btn").click();
      } else {
        await page.getByTestId(`expense-row-${createdExpenseId}`).click();
      }

      const inspectDialog = page.locator("#expenses-inspect-dialog");
      await expect(inspectDialog).toBeVisible();
      await expect(inspectDialog).toContainText(description);
      await expect(page.locator("#expenses-inspect-close-btn")).toBeVisible();
      await page.locator("#expenses-inspect-close-btn").click();
      await expect(inspectDialog).toBeHidden();

      errorGuard.assertNoErrors();
    } finally {
      if (createdExpenseId) {
        await page.request
          .delete(`/api/expenses/${createdExpenseId}`)
          .catch(() => {});
      }
    }
  });

  test("creates a group via Create Group modal on /split-groups and reflects it in the UI", async ({
    page,
    errorGuard,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    const groupName = `E2E Split Group ${Date.now()}`;
    let createdGroupId = "";

    try {
      await page.goto("/split-groups", { waitUntil: "networkidle" });
      await expect(
        page.getByRole("heading", { name: "Split Groups", exact: true }),
      ).toBeVisible();

      const createTrigger = isMobile
        ? page.locator("#mobile-split-groups-create-btn")
        : page.locator("#split-groups-create-btn");
      await expect(createTrigger).toBeVisible();
      await createTrigger.click();

      const dialog = page.locator("dialog#create-group-dialog[open]");
      await expect(dialog).toBeVisible();

      await page.locator("#create-group-name-input").fill(groupName);

      const createResponsePromise = page.waitForResponse(
        (res) =>
          res.request().method() === "POST" &&
          res.url().endsWith("/api/groups"),
      );

      await page.locator("#create-group-submit-btn").click();
      const createRes = await createResponsePromise;
      expect(createRes.status()).toBe(201);
      const createBody = (await createRes.json().catch(() => ({}))) as {
        id?: string;
        data?: { id?: string };
      };
      createdGroupId = createBody.data?.id ?? createBody.id ?? "";
      expect(createdGroupId).not.toBe("");

      await expect(dialog).toBeHidden();
      if (isMobile) {
        const groupCard = page.getByTestId(
          `mobile-group-card-${createdGroupId}`,
        );
        await expect(groupCard).toContainText(groupName);
        await expect(groupCard).toBeVisible();
      } else {
        await expect(page.getByText(groupName).first()).toBeVisible();
      }

      errorGuard.assertNoErrors();
    } finally {
      if (createdGroupId) {
        await deleteGroupViaApi(page, createdGroupId);
      }
    }
  });

  test("opens Record Settlement modal via UI and verifies form controls and amount validation", async ({
    page,
    errorGuard,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    await page.goto(`/split-groups?group=${SEEDED_GROUP_ID}`, {
      waitUntil: "networkidle",
    });

    const settleBtn = isMobile
      ? page.getByRole("button", { name: /Mark Settled|Pay/i }).first()
      : page.locator('[data-testid^="who-owes-settle-"]').first();
    await expect(settleBtn).toBeVisible();
    await settleBtn.click();

    const modal = page.locator("#record-settlement-dialog");
    await expect(modal).toBeVisible();
    await expect(page.locator("#settlement-modal-pair-select")).toBeVisible();
    const amountInput = page.locator("#settlement-modal-amount-input");
    await expect(amountInput).toBeVisible();

    const submitBtn = page
      .locator(
        "#settlement-modal-submit-btn, #settlement-modal-submit-pending-btn",
      )
      .first();
    await expect(submitBtn).toBeVisible();

    // Validate inline error on zero amount and disabled submit state.
    await amountInput.fill("0");
    await expect(
      modal.getByText("Enter a valid positive amount."),
    ).toBeVisible();
    await expect(submitBtn).toBeDisabled();

    // Restore a valid positive amount and verify error clears.
    await amountInput.fill("10.00");
    await expect(modal.getByText("Enter a valid positive amount.")).toHaveCount(
      0,
    );
    await expect(submitBtn).toBeEnabled();

    await page.locator("#settlement-modal-cancel-btn").click();
    await expect(modal).toBeHidden();

    errorGuard.assertNoErrors();
  });

  test("opens Global Search, renders matching results cleanly, and loads /settings sections without errors", async ({
    page,
    errorGuard,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    errorGuard.allow404Url(/\/api\/groups\?.*q=Trader/);
    const { userId } = await authenticateE2EUser(page, "seeded");
    await suppressOnboarding(page, userId);

    await page.goto("/dashboard", { waitUntil: "networkidle" });

    const searchTrigger = isMobile
      ? page.locator("#topbar-mobile-search-trigger-button")
      : page.locator("#topbar-search-trigger-button");
    await expect(searchTrigger).toBeVisible();
    await searchTrigger.click();

    const searchDialog = page.locator("#topbar-quick-search-dialog");
    await expect(searchDialog).toBeVisible();

    const searchInput = page.locator("#topbar-quick-search-input");
    await expect(searchInput).toBeVisible();
    await searchInput.fill("Trader Joe");

    await expect(
      searchDialog.getByText("Trader Joe's Groceries"),
    ).toBeVisible();
    await expect(page.locator("#topbar-quick-search-error")).toHaveCount(0);

    await page.keyboard.press("Escape");
    await expect(searchDialog).toBeHidden();

    // Verify Settings page renders profile and security sections cleanly.
    await page.goto("/settings", { waitUntil: "networkidle" });
    await expect(
      page.getByRole("heading", { name: "Settings", exact: true }),
    ).toBeVisible();
    await expect(page.getByText(DEMO_USER_EMAIL).first()).toBeVisible();
    if (!isMobile) {
      await expect(
        page.getByRole("heading", { name: /Profile & Identity/i }),
      ).toBeVisible();
    }
    await assertNoHorizontalOverflow(page, "settings");

    errorGuard.assertNoErrors();
  });
});
