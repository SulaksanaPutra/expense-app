import crypto from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { attachErrorGuard, expect, test, type Page } from "./helpers/error-guard";
import {
  authenticateContextAsUser,
  cleanupE2EGroupsForUser,
  createAdminSupabase,
  deleteE2EUsersById,
  ensureE2EUser,
} from "./helpers/supabase-auth";

const RUN_ID = `${Date.now()}`;
const E2E_PREFIX = `[E2E-worker-1-${RUN_ID}]`;
const E2E_USER_EMAIL = `e2e-253-helper-${RUN_ID}@ledgersplit.test`;
const E2E_USER_NAME = "Jordan Helper";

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

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function deleteGroupsByCreator(userId: string) {
  const admin = createAdminSupabase();
  const { data: groups } = await admin
    .from("groups")
    .select("id")
    .eq("created_by", userId);
  const ids = (groups ?? []).map((g) => g.id);
  if (ids.length === 0) return;
  await admin.from("notifications").delete().in("group_id", ids);
  await admin.from("reminder_logs").delete().in("group_id", ids);
  await admin.from("group_invites").delete().in("group_id", ids);
  await admin.from("settlements").delete().in("group_id", ids);
  const { data: groupExpenses } = await admin
    .from("expenses")
    .select("id")
    .in("group_id", ids);
  const expenseIds = (groupExpenses ?? []).map((e) => e.id);
  if (expenseIds.length > 0) {
    await admin.from("expense_adjustments").delete().in("expense_id", expenseIds);
    await admin.from("expense_revisions").delete().in("expense_id", expenseIds);
  }
  await admin.from("expenses").delete().in("group_id", ids);
  await admin.from("billing_cycles").delete().in("group_id", ids);
  await admin.from("group_audit_logs").delete().in("group_id", ids);
  await admin.from("group_members").delete().in("group_id", ids);
  await admin.from("groups").delete().in("id", ids);
}

test.describe("Floating AI Helper — Visibility, Ephemeral Chat, Redirects, Action Preview & A11y", () => {
  let userId = "";
  let seededGroupId = "";

  test.beforeAll(async () => {
    const user = await ensureE2EUser(E2E_USER_EMAIL, E2E_USER_NAME);
    userId = user.id;
    await cleanupE2EGroupsForUser(userId);
    await deleteGroupsByCreator(userId);

    const admin = createAdminSupabase();
    seededGroupId = crypto.randomUUID();
    const { error: grpErr } = await admin.from("groups").insert({
      id: seededGroupId,
      name: `${E2E_PREFIX} Seeded Group`,
      slug: `e2e-253-seed-${RUN_ID}`,
      group_type: "RESIDENTIAL",
      status: "ACTIVE",
      base_currency: "USD",
      split_mode: "EQUAL",
      operational_budget_cents: 250000,
      billing_cycle_anchor_day: 1,
      invite_token: `tok-253-${RUN_ID}`,
      invite_token_version: 1,
      created_by: userId,
    });
    if (grpErr) throw grpErr;

    const { error: memErr } = await admin.from("group_members").insert({
      group_id: seededGroupId,
      user_id: userId,
      role: "ADMIN",
      status: "ACTIVE",
      share_percentage: 100,
    });
    if (memErr) throw memErr;
  });

  test.afterAll(async () => {
    if (!userId) return;
    await deleteGroupsByCreator(userId);
    await cleanupE2EGroupsForUser(userId);
    await deleteE2EUsersById([userId]);
  });

  test("1. shows launcher on operational routes and hides it on /reports and /login", async ({
    page,
    context,
    browser,
    baseURL,
  }) => {
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    await authenticateContextAsUser(context, resolvedBaseUrl, E2E_USER_EMAIL);
    await suppressOnboarding(page, userId);

    for (const route of [
      "/dashboard",
      "/expenses",
      "/split-groups",
      "/settings",
    ]) {
      await page.goto(route, { waitUntil: "networkidle" });
      await expect(page.getByTestId("floating-ai-helper-launcher")).toBeVisible();
    }

    await page.goto("/reports", { waitUntil: "networkidle" });
    await expect(page.getByTestId("floating-ai-helper-launcher")).toHaveCount(0);

    const anonContext = await browser.newContext();
    const anonPage = await anonContext.newPage();
    const anonGuard = attachErrorGuard(anonPage);
    try {
      await anonPage.goto(`${resolvedBaseUrl}/login`, { waitUntil: "networkidle" });
      await expect(
        anonPage.getByTestId("floating-ai-helper-launcher"),
      ).toHaveCount(0);
      anonGuard.assertNoErrors();
    } finally {
      anonGuard.detach();
      await anonContext.close();
    }
  });

  test("2. explains page, writes zero helper storage keys, and resets ephemeral thread on context change", async ({
    page,
    context,
    baseURL,
  }) => {
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    await authenticateContextAsUser(context, resolvedBaseUrl, E2E_USER_EMAIL);
    await suppressOnboarding(page, userId);

    await page.route("**/api/ai-helper/chat", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            kind: "EXPLANATION",
            message: "Dashboard summarizes your net position and cycle spend.",
            capabilities: [
              "Review net settlement balance",
              "Record a peer settlement",
            ],
            followUpChips: ["Record a settlement"],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        }),
      });
    });

    await page.goto(`/dashboard?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await page.getByTestId("floating-ai-helper-quick-chip-0").click();

    await expect(
      page.getByText("Dashboard summarizes your net position and cycle spend."),
    ).toBeVisible();
    await expect(page.getByText("WHAT YOU CAN DO HERE")).toBeVisible();
    await expect(
      page.getByTestId("floating-ai-helper-followup-chip"),
    ).toHaveText("Record a settlement");

    const helperStorageKeys = await page.evaluate(() => {
      const localKeys = Object.keys(window.localStorage).filter((k) =>
        /helper/i.test(k),
      );
      const sessionKeys = Object.keys(window.sessionStorage).filter((k) =>
        /helper/i.test(k),
      );
      return [...localKeys, ...sessionKeys];
    });
    expect(helperStorageKeys).toEqual([]);

    await page.goto(`/expenses?group=${seededGroupId}&cycle=2026-12`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await expect(
      page.getByText("Dashboard summarizes your net position and cycle spend."),
    ).toHaveCount(0);
    await expect(page.getByTestId("floating-ai-helper-welcome")).toBeVisible();
  });

  test("3. renders explicit RedirectProposal without auto-navigating and preserves query params on click", async ({
    page,
    context,
    baseURL,
  }) => {
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    await authenticateContextAsUser(context, resolvedBaseUrl, E2E_USER_EMAIL);
    await suppressOnboarding(page, userId);

    const targetPath = `/expenses?group=${seededGroupId}&cycle=2026-11`;
    await page.route("**/api/ai-helper/chat", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            kind: "REDIRECT_PROPOSAL",
            message: "Adding an expense is handled on the Expenses page.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: {
              targetPageId: "expenses",
              targetPath,
              label: "Go to Expenses",
              reason: "Continue to Expenses with your active group and cycle.",
            },
          },
        }),
      });
    });

    await page.goto(`/dashboard?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await page
      .getByTestId("floating-ai-helper-input")
      .fill("Add a $40 dinner expense");
    await page.getByTestId("floating-ai-helper-send").click();

    const redirectLink = page.getByTestId("floating-ai-helper-redirect-link");
    await expect(redirectLink).toBeVisible();
    await expect(redirectLink).toHaveAttribute("href", targetPath);
    expect(page.url()).toContain("/dashboard");

    await redirectLink.click();
    await page.waitForURL((url) => url.pathname === "/expenses");
    expect(page.url()).toContain(`group=${seededGroupId}`);
    expect(page.url()).toContain("cycle=2026-11");
  });

  test("4. executes single-use ActionPreviewCard against live POST /api/groups and cleans up", async ({
    page,
    context,
    baseURL,
  }) => {
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    await authenticateContextAsUser(context, resolvedBaseUrl, E2E_USER_EMAIL);
    await suppressOnboarding(page, userId);

    const createdGroupName = `${E2E_PREFIX} Helper Created Group`;
    await page.route("**/api/ai-helper/chat", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            kind: "ACTION_PROPOSAL",
            message: "Ready to create your split group. Please review and confirm.",
            capabilities: [],
            followUpChips: [],
            actionProposal: {
              actionType: "CREATE_GROUP",
              title: "Create Split Group",
              targetMethod: "POST",
              targetEndpoint: "/api/groups",
              confirmLabel: "Create Group",
              payloadJson: JSON.stringify({
                name: createdGroupName,
                category: "TRIP",
                baseCurrency: "USD",
                splitMode: "EQUAL",
                billingCycleAnchorDay: 1,
              }),
            },
            actionPreviewFields: [
              { label: "Group Name", value: createdGroupName },
              { label: "Currency", value: "USD" },
              { label: "Split Mode", value: "EQUAL" },
            ],
            redirectProposal: null,
          },
        }),
      });
    });

    try {
      await page.goto(`/split-groups?group=${seededGroupId}&cycle=2026-11`, {
        waitUntil: "networkidle",
      });
      await page.getByTestId("floating-ai-helper-launcher").click();

      await page.getByTestId("floating-ai-helper-input").fill("Create a group");
      await page.getByTestId("floating-ai-helper-send").click();
      const cancelCard = page.getByTestId("action-preview-card").last();
      await expect(cancelCard).toBeVisible();
      await cancelCard.getByTestId("action-preview-card-cancel").click();
      await expect(
        cancelCard.getByTestId("action-preview-card-cancelled"),
      ).toBeVisible();

      await page
        .getByTestId("floating-ai-helper-input")
        .fill("Create a group again");
      await page.getByTestId("floating-ai-helper-send").click();
      const editCard = page.getByTestId("action-preview-card").last();
      await expect(editCard).toBeVisible();
      await editCard.getByTestId("action-preview-card-edit").click();
      await expect(page.getByTestId("floating-ai-helper-input")).toBeFocused();

      await page
        .getByTestId("floating-ai-helper-input")
        .fill("Confirm creating the group");
      await page.getByTestId("floating-ai-helper-send").click();
      const execCard = page.getByTestId("action-preview-card").last();
      await expect(execCard).toBeVisible();

      const createResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes("/api/groups") && res.request().method() === "POST",
      );
      await execCard.getByTestId("action-preview-card-confirm").click();
      const createResponse = await createResponsePromise;
      expect(createResponse.status()).toBeGreaterThanOrEqual(200);
      expect(createResponse.status()).toBeLessThan(300);

      await expect(
        execCard.getByTestId("action-preview-card-completed"),
      ).toBeVisible();
      await expect(
        execCard.getByTestId("action-preview-card-confirm"),
      ).toHaveCount(0);
    } finally {
      const admin = createAdminSupabase();
      const { data: created } = await admin
        .from("groups")
        .select("id")
        .eq("created_by", userId)
        .eq("name", createdGroupName);
      const ids = (created ?? []).map((g) => g.id);
      if (ids.length > 0) {
        await admin.from("group_audit_logs").delete().in("group_id", ids);
        await admin.from("group_members").delete().in("group_id", ids);
        await admin.from("groups").delete().in("id", ids);
      }
    }
  });

  test("5. passes axe-core accessibility and avoids MobileBottomNav overlap on desktop and mobile", async ({
    page,
    context,
    baseURL,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    const resolvedBaseUrl = baseURL || "http://127.0.0.1:3100";
    await authenticateContextAsUser(context, resolvedBaseUrl, E2E_USER_EMAIL);
    await suppressOnboarding(page, userId);

    await page.goto(`/dashboard?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await assertNoHorizontalOverflow(page);

    const launcher = page.getByTestId("floating-ai-helper-launcher");
    await expect(launcher).toBeVisible();
    await launcher.click();

    const panel = page.getByTestId("floating-ai-helper-panel");
    await expect(panel).toBeVisible();
    await assertNoHorizontalOverflow(page);

    const axeResults = await new AxeBuilder({ page })
      .include('[data-testid="floating-ai-helper-panel"]')
      .analyze();
    const blockingViolations = axeResults.violations.filter(
      (v) => v.impact === "critical" || v.impact === "serious",
    );
    expect(blockingViolations).toEqual([]);

    if (isMobile) {
      const bottomNav = page.locator(
        'nav[aria-label="Mobile primary navigation"]',
      );
      await expect(bottomNav).toBeVisible();
      const [navBox, launcherBox, panelBox] = await Promise.all([
        bottomNav.boundingBox(),
        launcher.boundingBox(),
        panel.boundingBox(),
      ]);
      expect(navBox).not.toBeNull();
      expect(launcherBox).not.toBeNull();
      expect(panelBox).not.toBeNull();
      if (navBox && launcherBox && panelBox) {
        expect(launcherBox.y + launcherBox.height).toBeLessThanOrEqual(
          navBox.y + 1,
        );
        expect(panelBox.y + panelBox.height).toBeLessThanOrEqual(navBox.y + 1);
      }
    }
  });
});
