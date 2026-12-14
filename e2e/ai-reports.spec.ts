import { expect, test, type Page } from "./helpers/error-guard";
import {
  authenticateContextAsUser,
  cleanupE2EGroupsForUser,
  createAdminSupabase,
  deleteE2EUsersById,
  ensureE2EUser,
} from "./helpers/supabase-auth";

const RUN_ID = Date.now();
const E2E_EMAIL = `e2e-reports-${RUN_ID}@ledgersplit.test`;
const E2E_FULL_NAME = "Alex Reports E2E";
const GROUP_USD_NAME = `[E2E] Reports Home ${RUN_ID}`;
const GROUP_EUR_NAME = `[E2E] Reports Euro Trip ${RUN_ID}`;

let e2eUserId = "";
let groupUsdId = "";
let groupEurId = "";

function getCurrentCycleSlug(): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}`;
}

function getCurrentCycleDate(day: number): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `${year}-${month}-${String(day).padStart(2, "0")}`;
}

async function assertNoHorizontalOverflow(page: Page): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function navigateToReports(page: Page, isMobile: boolean): Promise<void> {
  if (isMobile) {
    await page.locator("#topbar-mobile-menu-button").click();
    const drawerReportsLink = page
      .locator('#mobile-nav-drawer a[href^="/reports"], [role="dialog"] a[href^="/reports"]')
      .first();
    await expect(drawerReportsLink).toBeVisible();
    await drawerReportsLink.click();
  } else {
    const sidebarReportsLink = page
      .locator('[data-testid="desktop-sidebar"] a[href^="/reports"]')
      .first();
    await expect(sidebarReportsLink).toBeVisible();
    await sidebarReportsLink.click();
  }

  await page.waitForURL(/\/reports(\?|$)/);
  await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();
}

async function switchGlobalActiveGroup(
  page: Page,
  isMobile: boolean,
  groupName: string,
): Promise<void> {
  if (isMobile) {
    await page.locator("#topbar-mobile-menu-button").click();
    const trigger = page.locator("#mobile-sidebar-active-group-select");
    await expect(trigger).toBeVisible();
    await trigger.click();
    await page.getByRole("option", { name: new RegExp(groupName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).click();
    await page.keyboard.press("Escape");
  } else {
    const trigger = page.locator("#sidebar-active-group-select");
    await expect(trigger).toBeVisible();
    await trigger.click();
    await page.getByRole("option", { name: new RegExp(groupName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).click();
  }
}

async function stepGlobalCyclePrevious(page: Page, isMobile: boolean): Promise<void> {
  const selector = isMobile
    ? "#topbar-mobile-prev-cycle-button"
    : "#topbar-prev-cycle-button";
  await page.locator(selector).click();
}

function buildDeterministicQuickChatPayload(cycleSlug: string) {
  return {
    data: {
      status: "READY",
      assistantMessage: "Here is your spending summary grouped by category.",
      suggestedName: `Quick Category Spend ${RUN_ID}`,
      suggestedDescription: "Quick chat spending summary by category",
      spec: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "SINGLE_CYCLE",
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT", "COUNT"],
        filterCategories: [],
        filterPaidByIds: [],
        filterSplitMethods: [],
        filterIsLocked: null,
        filterSearch: null,
        sortField: "SUM_AMOUNT",
        sortDirection: "DESC",
        kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
      },
      scopeOverride: null,
      resolvedEntities: [
        { entityType: "USER", id: e2eUserId, label: E2E_FULL_NAME },
      ],
      clarificationCandidates: [],
      columns: [
        { key: "category", label: "Category", type: "STRING", align: "LEFT", sortable: true },
        { key: "sumAmountCents", label: "Total Spend", type: "MONEY", align: "RIGHT", sortable: true, currencyKey: "currency" },
        { key: "count", label: "Expenses", type: "NUMBER", align: "RIGHT", sortable: true },
      ],
      rows: [
        {
          rowKey: "Groceries|USD",
          category: "Groceries",
          currency: "USD",
          sumAmountCents: 18500,
          count: 2,
        },
        {
          rowKey: "Dining & Social|EUR",
          category: "Dining & Social",
          currency: "EUR",
          sumAmountCents: 9500,
          count: 1,
        },
      ],
      filters: [],
      summary: [
        { kpiKey: "TOTAL_SPEND", label: "Total Spend", currency: "USD", amountCents: 18500, count: 2 },
        { kpiKey: "TOTAL_SPEND", label: "Total Spend", currency: "EUR", amountCents: 9500, count: 1 },
      ],
      entities: [
        { entityType: "USER", id: e2eUserId, label: E2E_FULL_NAME, secondaryLabel: E2E_EMAIL, avatarUrl: null },
      ],
    },
    meta: {
      isMock: false,
      truncated: false,
      totalCount: 2,
      limit: 10,
      cycleSlug,
      lastSyncedAt: new Date().toISOString(),
    },
  };
}

function buildDeterministicBuilderPayload(cycleSlug: string) {
  return {
    data: {
      status: "READY",
      assistantMessage: "Built a multi-currency expense breakdown by category.",
      suggestedName: `E2E Builder Report ${RUN_ID}`,
      suggestedDescription: "Category spend across accessible groups",
      spec: {
        schemaVersion: 1,
        dataset: "EXPENSE_REPORTS",
        timeWindow: "SINGLE_CYCLE",
        groupBy: ["category"],
        metrics: ["SUM_AMOUNT", "COUNT"],
        filterCategories: [],
        filterPaidByIds: [],
        filterSplitMethods: [],
        filterIsLocked: null,
        filterSearch: null,
        sortField: "SUM_AMOUNT",
        sortDirection: "DESC",
        kpis: ["TOTAL_SPEND", "TOP_SPENDER", "LOCK_COVERAGE"],
      },
      resolvedEntities: [
        { entityType: "USER", id: e2eUserId, label: E2E_FULL_NAME },
      ],
      clarificationCandidates: [],
      previewColumns: [
        { key: "category", label: "Category", type: "STRING", align: "LEFT", sortable: true },
        { key: "sumAmountCents", label: "Total Spend", type: "MONEY", align: "RIGHT", sortable: true, currencyKey: "currency" },
        { key: "count", label: "Expenses", type: "NUMBER", align: "RIGHT", sortable: true },
      ],
      previewRows: [
        {
          rowKey: "sample-groceries",
          category: "Groceries",
          currency: "USD",
          sumAmountCents: 24000,
          count: 3,
        },
      ],
      previewFilters: [],
      previewSummary: [
        { kpiKey: "TOTAL_SPEND", label: "Total Spend", currency: "USD", amountCents: 24000, count: 3 },
      ],
      previewEntities: [
        { entityType: "USER", id: e2eUserId, label: E2E_FULL_NAME, secondaryLabel: E2E_EMAIL, avatarUrl: null },
      ],
    },
    meta: {
      isMock: true,
      truncated: false,
      totalCount: 1,
      limit: 1,
      cycleSlug,
      lastSyncedAt: null,
    },
  };
}

test.describe.serial("AI Reports & Saved Templates E2E (#244 + #247)", () => {
  test.beforeAll(async () => {
    const user = await ensureE2EUser(E2E_EMAIL, E2E_FULL_NAME);
    e2eUserId = user.id;

    const admin = createAdminSupabase();
    await cleanupE2EGroupsForUser(e2eUserId);
    await admin.from("report_templates").delete().eq("user_id", e2eUserId);

    const { data: usdGroup, error: usdErr } = await admin
      .from("groups")
      .insert({
        name: GROUP_USD_NAME,
        slug: `e2e-reports-usd-${RUN_ID}`,
        group_type: "RESIDENTIAL",
        category: "HOME",
        status: "ACTIVE",
        base_currency: "USD",
        split_mode: "EQUAL",
        created_by: e2eUserId,
      })
      .select("id")
      .single();
    if (usdErr || !usdGroup) throw usdErr ?? new Error("Failed to seed USD group");
    groupUsdId = usdGroup.id;

    const { data: eurGroup, error: eurErr } = await admin
      .from("groups")
      .insert({
        name: GROUP_EUR_NAME,
        slug: `e2e-reports-eur-${RUN_ID}`,
        group_type: "TRIP",
        category: "TRIP",
        status: "ACTIVE",
        base_currency: "EUR",
        split_mode: "EQUAL",
        created_by: e2eUserId,
      })
      .select("id")
      .single();
    if (eurErr || !eurGroup) throw eurErr ?? new Error("Failed to seed EUR group");
    groupEurId = eurGroup.id;

    const { error: memberErr } = await admin.from("group_members").insert([
      {
        group_id: groupUsdId,
        user_id: e2eUserId,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 100,
        share_units: 1,
      },
      {
        group_id: groupEurId,
        user_id: e2eUserId,
        role: "ADMIN",
        status: "ACTIVE",
        share_percentage: 100,
        share_units: 1,
      },
    ]);
    if (memberErr) throw memberErr;

    const { error: expenseErr } = await admin.from("expenses").insert([
      {
        group_id: groupUsdId,
        created_by: e2eUserId,
        paid_by: e2eUserId,
        description: "Whole Foods Weekly Groceries",
        category: "Groceries",
        expense_date: getCurrentCycleDate(4),
        amount_cents: 12500,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [{ user_id: e2eUserId, share_cents: 12500 }],
        is_locked: true,
      },
      {
        group_id: groupUsdId,
        created_by: e2eUserId,
        paid_by: e2eUserId,
        description: "Fiber Internet Utility",
        category: "Housing & Utilities",
        expense_date: getCurrentCycleDate(6),
        amount_cents: 6000,
        currency: "USD",
        split_method: "EQUAL",
        split_breakdown: [{ user_id: e2eUserId, share_cents: 6000 }],
        is_locked: false,
      },
      {
        group_id: groupEurId,
        created_by: e2eUserId,
        paid_by: e2eUserId,
        description: "Lisbon Bistro Dinner",
        category: "Dining & Social",
        expense_date: getCurrentCycleDate(5),
        amount_cents: 9500,
        currency: "EUR",
        split_method: "EQUAL",
        split_breakdown: [{ user_id: e2eUserId, share_cents: 9500 }],
        is_locked: false,
      },
    ]);
    if (expenseErr) throw expenseErr;
  });

  test.afterAll(async () => {
    if (!e2eUserId) return;
    const admin = createAdminSupabase();
    await admin.from("report_templates").delete().eq("user_id", e2eUserId);
    await cleanupE2EGroupsForUser(e2eUserId);
    await deleteE2EUsersById([e2eUserId]);
  });

  test("navigates to /reports, exercises QuickReportChatDrawer, handoff, Clear, and 503/429 resilience", async ({
    page,
    context,
    baseURL,
    errorGuard,
  }, testInfo) => {
    errorGuard.allowUrl(/\/api\/ai\/reports\/quick-chat/);
    errorGuard.allowStatus(503);
    errorGuard.allowStatus(429);
    const isMobile = testInfo.project.name.includes("mobile");
    const cycleSlug = getCurrentCycleSlug();

    await authenticateContextAsUser(context, baseURL || "http://127.0.0.1:3100", E2E_EMAIL);
    await page.goto("/dashboard");
    await navigateToReports(page, isMobile);
    await assertNoHorizontalOverflow(page);

    let quickChatMode: "ready" | "503" | "429" = "ready";
    await page.route("**/api/ai/reports/quick-chat", async (route) => {
      if (quickChatMode === "503") {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            error: "AI service unavailable",
            code: "AI_SERVICE_UNAVAILABLE",
          }),
        });
        return;
      }
      if (quickChatMode === "429") {
        await route.fulfill({
          status: 429,
          headers: { "Retry-After": "120" },
          contentType: "application/json",
          body: JSON.stringify({
            error: "Rate limit exceeded",
            code: "RATE_LIMIT_EXCEEDED",
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildDeterministicQuickChatPayload(cycleSlug)),
      });
    });

    await page.getByTestId("reports-quick-chat-btn").click();
    await expect(page.getByTestId("quick-report-chat-drawer")).toBeVisible();

    await page
      .getByTestId("quick-chat-composer-input")
      .fill("Top spending by category this month");
    await page.getByTestId("quick-chat-send-btn").click();

    const answerCard = page.locator('[data-testid^="quick-chat-answer-card-"]').first();
    await expect(answerCard).toBeVisible();
    const quickRowCount = await answerCard.locator("tbody tr").count();
    expect(quickRowCount).toBeGreaterThan(0);
    expect(quickRowCount).toBeLessThanOrEqual(10);

    const downloadPromise = page.waitForEvent("download");
    await answerCard.locator('[data-testid^="quick-chat-export-btn-"]').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.csv$/i);

    const saveResponsePromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/report-templates") &&
        res.request().method() === "POST",
    );
    const saveBtn = answerCard.locator('[data-testid^="quick-chat-save-btn-"]');
    await saveBtn.click();
    const saveRes = await saveResponsePromise;
    expect(saveRes.status()).toBe(201);
    await expect(saveBtn).toHaveText(/Saved/i);

    await answerCard.locator('[data-testid^="quick-chat-builder-btn-"]').click();
    await expect(page.getByTestId("ai-report-builder-modal")).toBeVisible();
    await expect(page.getByTestId("ai-builder-title-input")).toHaveValue(
      `Quick Category Spend ${RUN_ID}`,
    );
    await page.getByTestId("ai-builder-cancel-btn").click();
    await expect(page.getByTestId("ai-report-builder-modal")).toBeHidden();

    await page.getByTestId("reports-quick-chat-btn").click();
    await expect(page.getByTestId("quick-report-chat-drawer")).toBeVisible();
    await page.getByTestId("quick-chat-clear-btn").click();
    await expect(page.getByTestId("quick-chat-empty-state")).toBeVisible();

    quickChatMode = "503";
    await page
      .getByTestId("quick-chat-composer-input")
      .fill("Show utilities spend");
    await page.getByTestId("quick-chat-send-btn").click();
    await expect(page.getByTestId("quick-chat-banner")).toContainText(
      /temporarily unavailable/i,
    );

    quickChatMode = "429";
    await page
      .getByTestId("quick-chat-composer-input")
      .fill("Show dining spend");
    await page.getByTestId("quick-chat-send-btn").click();
    await expect(page.getByTestId("quick-chat-banner")).toContainText(
      /rate limit/i,
    );

    await page.keyboard.press("Escape");
    await expect(
      page.getByRole("heading", { name: `Quick Category Spend ${RUN_ID}` }),
    ).toBeVisible();
  });

  test("builds template in AiReportBuilderModal, verifies live /reports/[id] Viewer, and deletes via ConfirmDialog", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const cycleSlug = getCurrentCycleSlug();
    const templateTitle = `E2E Builder Report ${RUN_ID}-${isMobile ? "m" : "d"}`;

    await authenticateContextAsUser(context, baseURL || "http://127.0.0.1:3100", E2E_EMAIL);
    await page.goto("/reports");
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toBeVisible();

    await page.route("**/api/ai/reports/builder", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(buildDeterministicBuilderPayload(cycleSlug)),
      });
    });

    await page.getByTestId("reports-create-new-btn").click();
    await expect(page.getByTestId("ai-report-builder-modal")).toBeVisible();

    await page
      .getByTestId("ai-builder-chat-input")
      .fill("Group all expenses by category for this cycle");
    await page.getByTestId("ai-builder-chat-send-btn").click();

    await expect(page.getByTestId("ai-builder-interpreted-spec")).toBeVisible();

    if (isMobile) {
      const mobileTabs = page.getByTestId("ai-builder-mobile-tabs");
      await expect(mobileTabs).toBeVisible();
      await mobileTabs.getByRole("tab", { name: "Preview" }).click();
      await expect(page.getByTestId("ai-builder-preview-pane")).toBeVisible();
      await mobileTabs.getByRole("tab", { name: "AI Chat" }).click();
      await expect(page.getByTestId("ai-builder-chat-pane")).toBeVisible();
      await mobileTabs.getByRole("tab", { name: "Preview" }).click();
    }

    await expect(page.getByTestId("ai-builder-sample-badge")).toBeVisible();
    await expect(page.getByTestId("ai-builder-export-csv-btn")).toBeDisabled();

    const livePreviewPromise = page.waitForResponse(
      (res) =>
        res.url().includes("/api/ai/reports/preview") &&
        res.request().method() === "POST",
    );
    await page.getByTestId("ai-builder-test-live-btn").click();
    const livePreviewRes = await livePreviewPromise;
    expect(livePreviewRes.status()).toBe(200);

    await expect(page.getByTestId("ai-builder-live-badge")).toBeVisible();
    await expect(page.getByTestId("ai-builder-export-csv-btn")).toBeEnabled();

    await page.getByTestId("ai-builder-title-input").fill(templateTitle);
    await page.getByTestId("ai-builder-save-btn").click();

    await page.waitForURL(/\/reports\/[0-9a-f-]{36}/i);
    await expect(page.getByTestId("report-viewer-root")).toBeVisible();
    await expect(page.getByRole("heading", { name: templateTitle })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    const totalSpendKpi = page.getByTestId("report-kpi-total-spend");
    await expect(totalSpendKpi).toBeVisible();
    await expect(page.getByTestId("report-kpi-secondary-currency-EUR")).toBeVisible();

    const filterBar = page.getByTestId("report-filter-bar");
    await expect(filterBar).toBeVisible();
    await expect(filterBar.getByLabel(/filter by group/i)).toHaveCount(0);
    await expect(filterBar.getByLabel(/filter by cycle/i)).toHaveCount(0);

    await page.getByTestId("report-filter-locked-only").click();
    await page.getByTestId("report-filter-description").fill("Groceries");
    await expect(page.getByTestId("report-filter-reset")).toBeEnabled();
    await page.getByTestId("report-filter-reset").click();
    await expect(page.getByTestId("report-filter-description")).toHaveValue("");

    await switchGlobalActiveGroup(page, isMobile, GROUP_USD_NAME);
    await expect(page.getByTestId("report-viewer-subtitle")).toContainText(GROUP_USD_NAME);

    const subtitleBeforeCycleStep = await page
      .getByTestId("report-viewer-subtitle")
      .innerText();
    await stepGlobalCyclePrevious(page, isMobile);
    await expect(page.getByTestId("report-viewer-subtitle")).not.toHaveText(
      subtitleBeforeCycleStep,
    );

    const refreshResPromise = page.waitForResponse(
      (res) =>
        /\/api\/report-templates\/[0-9a-f-]{36}\/run/i.test(res.url()) &&
        res.request().method() === "POST",
    );
    await page.getByTestId("report-viewer-refresh-btn").click();
    const refreshRes = await refreshResPromise;
    expect(refreshRes.status()).toBe(200);

    const viewerCsvPromise = page.waitForEvent("download");
    await page.getByTestId("report-viewer-export-csv-btn").click();
    const viewerCsv = await viewerCsvPromise;
    expect(viewerCsv.suggestedFilename()).toMatch(/\.csv$/i);

    await page.getByTestId("report-viewer-breadcrumb-reports").click();
    await page.waitForURL(/\/reports(\?|$)/);
    await expect(page.getByRole("heading", { name: templateTitle })).toBeVisible();

    await page
      .getByRole("button", { name: `Template options for ${templateTitle}` })
      .click();
    await page.getByRole("menuitem", { name: "Delete" }).click();

    const deleteResPromise = page.waitForResponse(
      (res) =>
        /\/api\/report-templates\/[0-9a-f-]{36}$/i.test(res.url()) &&
        res.request().method() === "DELETE",
    );
    await page.getByRole("button", { name: "Delete template" }).click();
    const deleteRes = await deleteResPromise;
    expect(deleteRes.status()).toBe(200);

    await expect(page.getByRole("heading", { name: templateTitle })).toHaveCount(0);
  });
});
