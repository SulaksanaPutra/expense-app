import AxeBuilder from "@axe-core/playwright";
import {
  attachErrorGuard,
  expect,
  stubExternalFonts,
  test,
  type Page,
} from "./helpers/error-guard";
import {
  createGroupViaApi,
  createExpenseViaApi,
  deleteGroupViaApi,
  authenticateE2EUser,
  suppressOnboarding as suppressDemoOnboarding,
} from "./helpers/demo-auth";

const RUN_ID = `${Date.now()}`;
const E2E_PREFIX = `[E2E-worker-1-${RUN_ID}]`;

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.innerWidth);
}

async function forceNavigatorOnline(page: Page) {
  await page.addInitScript(() => {
    try {
      Object.defineProperty(Navigator.prototype, "onLine", {
        get: () => true,
        configurable: true,
      });
    } catch {
      // Fallback if prototype property is non-configurable in this browser build
    }
  });
}

test.describe("Floating AI Helper — Wave 4 Controller, Spotlight Inspect Overlay, Merged Offline Welcome & A11y", () => {
  let userId = "";
  let seededGroupId = "";

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    userId = (await authenticateE2EUser(page, "seeded")).userId;
    const group = await createGroupViaApi(page, {
      name: `${E2E_PREFIX} Seeded Group ${RUN_ID}`,
      operationalBudgetCents: 250000,
    });
    seededGroupId = group.id;
    await createExpenseViaApi(page, {
      groupId: seededGroupId,
      description: `${E2E_PREFIX} Seeded Expense`,
      category: "Groceries",
      expenseDate: "2026-11-10",
      amountCents: 4500,
      currency: "USD",
    });
    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    if (!seededGroupId) return;
    const context = await browser.newContext();
    const page = await context.newPage();
    await authenticateE2EUser(page, "seeded");
    await deleteGroupViaApi(page, seededGroupId);
    await context.close();
  });

  test("1. shows launcher on operational routes and hides it on /reports and /login", async ({
    page,
    browser,
    baseURL,
  }) => {
    const resolvedBaseUrl = baseURL || process.env.E2E_BASE_URL || "";
    if (!resolvedBaseUrl) {
      throw new Error("Missing baseURL / E2E_BASE_URL.");
    }
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

    for (const route of [
      "/dashboard",
      "/expenses",
      "/split-groups",
      "/settings",
    ]) {
      await page.goto(route, { waitUntil: "networkidle" });
      await expect(
        page.getByTestId("floating-ai-helper-launcher"),
      ).toBeVisible();
    }

    await page.goto("/reports", { waitUntil: "networkidle" });
    await expect(page.getByTestId("floating-ai-helper-launcher")).toHaveCount(
      0,
    );

    const anonContext = await browser.newContext();
    const anonPage = await anonContext.newPage();
    await stubExternalFonts(anonPage);
    const anonGuard = attachErrorGuard(anonPage);
    try {
      await anonPage.goto(`${resolvedBaseUrl}/login`, {
        waitUntil: "networkidle",
      });
      await expect(
        anonPage.getByTestId("floating-ai-helper-launcher"),
      ).toHaveCount(0);
      anonGuard.assertNoErrors();
    } finally {
      anonGuard.detach();
      await anonContext.close();
    }
  });

  test("2. opens tour-spotlight inspect overlay on Explain this page, cancels on Esc, and explains registered target with quick chips returning", async ({
    page,
  }) => {
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

    await page.goto(`/dashboard?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await expect(
      page.getByTestId("ai-helper-controller-starter"),
    ).toBeVisible();
    await expect(
      page.getByTestId("floating-ai-helper-quick-chip-0"),
    ).toBeVisible();

    await page.getByTestId("floating-ai-helper-quick-chip-0").click();
    await expect(page.getByTestId("floating-ai-helper-panel")).toHaveCount(0);
    const banner = page.getByTestId("ai-helper-inspect-banner");
    await expect(banner).toBeVisible();
    const bannerText = (await banner.textContent()) ?? "";
    expect(bannerText).not.toContain("•");
    expect(bannerText).not.toContain("·");

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("ai-helper-inspect-banner")).toHaveCount(0);
    await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();

    await page.getByTestId("floating-ai-helper-quick-chip-0").click();
    await expect(page.getByTestId("ai-helper-inspect-banner")).toBeVisible();

    const target = page
      .locator(
        '[data-testid="kpi-net-settlement-balance"]:visible, [data-tour="dashboard-kpis"]:visible, [data-testid="desktop-sidebar"]:visible',
      )
      .first();
    await target.hover();
    await expect(page.getByTestId("ai-helper-inspect-cutout")).toBeVisible();
    await expect(page.getByTestId("ai-helper-inspect-cutout")).toHaveClass(
      /tour-spotlight-scrim/,
    );
    await expect(page.getByTestId("ai-helper-inspect-cutout")).toHaveClass(
      /border-primary-focus/,
    );
    await expect(page.getByTestId("ai-helper-inspect-label")).toBeVisible();

    await target.click();
    await expect(page.getByTestId("ai-helper-inspect-banner")).toHaveCount(0);
    await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();
    const assistantMsg = page
      .getByTestId("floating-ai-helper-assistant-msg")
      .last();
    await expect(assistantMsg).toBeVisible();
    await expect(assistantMsg).toContainText("LedgerSplit Helper");
    await expect(assistantMsg).toContainText(/^LedgerSplit HelperThis /);
    await expect(
      page.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveCount(0);
    await expect(page.getByTestId("ai-helper-controller-chat")).toBeVisible();
    await expect(
      page.getByTestId("floating-ai-helper-quick-chip-0"),
    ).toBeVisible();
  });

  test("3. supports Revert icon and RedirectProposal preserving query params", async ({
    page,
    errorGuard,
  }) => {
    errorGuard.allow404Url(/\/api\/settlements\?/);
    errorGuard.allow404Url(/\/api\/notifications(?:\?|$)/);
    await forceNavigatorOnline(page);
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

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

    await expect(
      page.getByTestId("floating-ai-helper-redirect-link"),
    ).toBeVisible();
    await expect(
      page.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveCount(0);
    await page.getByTestId("floating-ai-helper-revert-msg").click();
    await expect(page.getByTestId("floating-ai-helper-input")).toHaveValue(
      "Add a $40 dinner expense",
    );
    await expect(
      page.getByTestId("ai-helper-controller-starter"),
    ).toBeVisible();

    await page.getByTestId("floating-ai-helper-send").click();
    const redirectLink = page.getByTestId("floating-ai-helper-redirect-link");
    await expect(redirectLink).toHaveAttribute("href", targetPath);
    await redirectLink.click();
    await page.waitForURL((url) => url.pathname === "/expenses");
    expect(page.url()).toContain(`group=${seededGroupId}`);
    expect(page.url()).toContain("cycle=2026-11");
  });

  test("4. executes flat single-use ActionProposal with no Ready badge and restores quick chips after Cancel and Confirm", async ({
    page,
    errorGuard,
  }) => {
    errorGuard.allow404Url(/\/api\/settlements\?/);
    errorGuard.allow404Url(/\/api\/notifications(?:\?|$)/);
    errorGuard.allow404Url(/\/api\/reminders(?:\?|$)/);
    await forceNavigatorOnline(page);
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

    const createdGroupName = `${E2E_PREFIX} Helper Created Group`;
    await page.route("**/api/ai-helper/chat", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            kind: "ACTION_PROPOSAL",
            message:
              "Review this split group proposal and confirm to create it.",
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
      // Phrase avoids deterministic-first CREATE_GROUP_RE so the mocked /api/ai-helper/chat ACTION_PROPOSAL path is exercised.
      await page
        .getByTestId("floating-ai-helper-input")
        .fill("Spin up a shared ledger");
      await page.getByTestId("floating-ai-helper-send").click();

      await expect(
        page.getByTestId("ai-helper-controller-confirmation"),
      ).toBeVisible();
      await expect(page.getByTestId("action-preview-card-status")).toHaveCount(
        0,
      );
      await expect(page.getByTestId("action-preview-card-confirm")).toHaveCount(
        0,
      );
      await expect(
        page.getByTestId("floating-ai-helper-quick-chip-0"),
      ).toHaveCount(0);

      await page.getByTestId("floating-ai-helper-cancel-action").click();
      await expect(
        page.getByTestId("action-preview-card-cancelled").last(),
      ).toBeVisible();
      await expect(
        page.getByTestId("floating-ai-helper-quick-chip-0"),
      ).toBeVisible();

      await page
        .getByTestId("floating-ai-helper-input")
        .fill("Spin up a shared ledger again");
      await page.getByTestId("floating-ai-helper-send").click();
      await expect(
        page.getByTestId("ai-helper-controller-confirmation"),
      ).toBeVisible();

      const createResponsePromise = page.waitForResponse(
        (res) =>
          res.url().includes("/api/groups") &&
          res.request().method() === "POST",
      );
      await page.getByTestId("floating-ai-helper-confirm-action").click();
      const createResponse = await createResponsePromise;
      expect(createResponse.status()).toBeGreaterThanOrEqual(200);
      expect(createResponse.status()).toBeLessThan(300);

      await expect(
        page.getByTestId("action-preview-card-completed").last(),
      ).toBeVisible();
      await expect(
        page.getByTestId("action-preview-card-status").last(),
      ).toHaveText("Saved");
      await expect(
        page.getByTestId("ai-helper-controller-confirmation"),
      ).toHaveCount(0);
      await expect(
        page.getByTestId("floating-ai-helper-quick-chip-0"),
      ).toBeVisible();
    } finally {
      const listRes = await page.request.get("/api/groups");
      if (listRes.ok()) {
        const listJson = (await listRes.json().catch(() => null)) as {
          groups?: Array<{ id: string; name: string }>;
          data?: Array<{ id: string; name: string }>;
        } | null;
        const groups = listJson?.groups ?? listJson?.data ?? [];
        for (const g of groups) {
          if (g.name === createdGroupName) {
            await deleteGroupViaApi(page, g.id);
          }
        }
      }
    }
  });

  test("5. passes axe-core accessibility and avoids MobileBottomNav overlap on desktop and mobile", async ({
    page,
  }, testInfo) => {
    const isMobile = testInfo.project.name.includes("mobile");
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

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
      .options({ preload: false })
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

  test("6. merges offline notice into welcome bubble with persistent Reconnect button and clears on probe success", async ({
    page,
    errorGuard,
  }) => {
    await forceNavigatorOnline(page);
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

    errorGuard.allowUrl(/\/api\/ai-helper\/(chat|status)/);
    errorGuard.allowStatus(503);
    errorGuard.allowConsole(/net::ERR_FAILED|Failed to load resource/i);

    let liveAvailable = false;
    await page.route("**/api/ai-helper/chat", async (route) => {
      if (!liveAvailable) {
        await route.abort("failed");
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: {
            kind: "EXPLANATION",
            message: "Live AI connection restored successfully.",
            capabilities: [],
            followUpChips: [],
            actionProposal: null,
            actionPreviewFields: [],
            redirectProposal: null,
          },
        }),
      });
    });

    await page.route("**/api/ai-helper/status", async (route) => {
      if (!liveAvailable) {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({
            data: { liveAvailable: false, reason: "UPSTREAM_UNAVAILABLE" },
          }),
        });
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          data: { liveAvailable: true, reason: "OK" },
        }),
      });
    });

    await page.goto(`/expenses?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    // OUT_OF_SCOPE prompt bypasses deterministic-first routing so the /api/ai-helper/chat failure triggers offline fallback.
    await page
      .getByTestId("floating-ai-helper-input")
      .fill("Compare my spending month over month");
    await page.getByTestId("floating-ai-helper-send").click();

    await expect(
      page.getByTestId("floating-ai-helper-mode-banner"),
    ).toHaveCount(0);
    await expect(page.getByTestId("floating-ai-helper-mode-pill")).toHaveCount(
      0,
    );
    await expect(
      page.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveCount(0);

    const welcome = page.getByTestId("floating-ai-helper-welcome");
    await expect(welcome).toContainText("Live AI is currently offline.");
    await expect(page.getByTestId("floating-ai-helper-retry-live")).toHaveText(
      "Reconnect",
    );

    await page.getByTestId("floating-ai-helper-retry-live").click();
    await expect(
      page.getByTestId("floating-ai-helper-reconnect-feedback"),
    ).toHaveText("Still offline");
    await expect(
      page.getByTestId("floating-ai-helper-retry-live"),
    ).toBeVisible();

    liveAvailable = true;
    await page.getByTestId("floating-ai-helper-retry-live").click();
    await expect(page.getByTestId("floating-ai-helper-retry-live")).toHaveCount(
      0,
    );
    await expect(welcome).not.toContainText("Live AI is currently offline.");
  });

  test("7. runs guided edit-row flow offline on /expenses with merged welcome notice", async ({
    page,
    errorGuard,
  }) => {
    await forceNavigatorOnline(page);
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

    errorGuard.allowUrl(/\/api\/ai-helper\/chat/);
    errorGuard.allowStatus(503);
    errorGuard.allowConsole(/net::ERR_FAILED|Failed to load resource/i);

    await page.route("**/api/ai-helper/chat", async (route) => {
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          code: "AI_SERVICE_UNAVAILABLE",
          error: "Unavailable",
        }),
      });
    });

    await page.goto(`/expenses?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    // First trigger a 503 via an OUT_OF_SCOPE prompt so the helper transitions into offline fallback mode.
    await page
      .getByTestId("floating-ai-helper-input")
      .fill("Compare my spending month over month");
    await page.getByTestId("floating-ai-helper-send").click();

    await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();
    await expect(page.getByTestId("floating-ai-helper-welcome")).toContainText(
      "Live AI is currently offline.",
    );

    // Then verify the guided edit-row flow runs locally while offline.
    await page.getByTestId("floating-ai-helper-input").fill("Edit an expense");
    await page.getByTestId("floating-ai-helper-send").click();
    await expect(page.getByTestId("ai-helper-controller-guided")).toBeVisible();
    await expect(page.getByTestId("floating-ai-helper-welcome")).toContainText(
      "Live AI is currently offline.",
    );
    await expect(
      page.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveCount(0);
  });
});
