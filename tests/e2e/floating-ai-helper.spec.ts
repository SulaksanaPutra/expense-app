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

test.describe("Floating AI Helper — Visibility, Ephemeral Chat, Redirects, Action Preview & A11y", () => {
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

  test("2. explains page, writes zero helper storage keys, and resets ephemeral thread on context change", async ({
    page,
  }) => {
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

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
  }) => {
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
  }) => {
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
              "Ready to create your split group. Please review and confirm.",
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
          res.url().includes("/api/groups") &&
          res.request().method() === "POST",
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

  test("6. falls back to internal helper on network failure, renders deterministic ActionPreviewCard, writes zero storage, and recovers on Retry live AI", async ({
    page,
    errorGuard,
  }) => {
    await authenticateE2EUser(page, "seeded");
    await suppressDemoOnboarding(page, userId);

    errorGuard.allowUrl(/\/api\/ai-helper\/chat/);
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

    await page.goto(`/expenses?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await page
      .getByTestId("floating-ai-helper-input")
      .fill('Add expense "Dinner" $45');
    await page.getByTestId("floating-ai-helper-send").click();

    await expect(
      page.getByTestId("floating-ai-helper-mode-banner"),
    ).toBeVisible();
    await expect(
      page.getByTestId("floating-ai-helper-mode-pill"),
    ).toHaveText("Offline mode");
    await expect(
      page.getByTestId("floating-ai-helper-internal-badge"),
    ).toHaveText("Internal");

    const previewCard = page.getByTestId("action-preview-card").last();
    await expect(previewCard).toBeVisible();
    await expect(previewCard).toContainText("Dinner");
    await expect(previewCard).toContainText("Dining & Social");
    await expect(previewCard).toContainText("45.00");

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

    liveAvailable = true;
    await page.getByTestId("floating-ai-helper-retry-live").click();

    await expect(
      page.getByText("Live AI connection restored successfully."),
    ).toBeVisible();
    await expect(
      page.getByTestId("floating-ai-helper-mode-banner"),
    ).toHaveCount(0);
  });

  test("7. runs guided internal CREATE_EXPENSE flow offline without clipping drawer header and writes zero storage", async ({
    page,
    errorGuard,
  }) => {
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
          error: "Service unavailable",
        }),
      });
    });

    await page.goto(`/expenses?group=${seededGroupId}&cycle=2026-11`, {
      waitUntil: "networkidle",
    });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await page
      .getByTestId("floating-ai-helper-input")
      .fill("Add a shared expense");
    await page.getByTestId("floating-ai-helper-send").click();

    await expect(page.getByText(/Step 1 of 3/i)).toBeVisible();
    const panelBox = await page
      .getByTestId("floating-ai-helper-panel")
      .boundingBox();
    expect(panelBox).not.toBeNull();
    if (panelBox) {
      expect(panelBox.y).toBeGreaterThanOrEqual(0);
    }

    await page.getByTestId("floating-ai-helper-input").fill("Sushi Bar");
    await page.getByTestId("floating-ai-helper-send").click();
    await expect(page.getByText(/Step 2 of 3/i)).toBeVisible();

    await page.getByTestId("floating-ai-helper-input").fill("invalid");
    await page.getByTestId("floating-ai-helper-send").click();
    await expect(
      page.getByText(/couldn't understand that input for Amount \*/i),
    ).toBeVisible();

    await page.getByTestId("floating-ai-helper-input").fill("45.50");
    await page.getByTestId("floating-ai-helper-send").click();
    await expect(page.getByText(/Step 3 of 3/i)).toBeVisible();

    await page
      .getByTestId("floating-ai-helper-guided-option")
      .filter({ hasText: "Dining & Social" })
      .click();

    const previewCard = page.getByTestId("action-preview-card").last();
    await expect(previewCard).toBeVisible();
    await expect(previewCard).toContainText("Sushi Bar");
    await expect(previewCard).toContainText("Dining & Social");
    await expect(previewCard).toContainText("45.50");

    const finalPanelBox = await page
      .getByTestId("floating-ai-helper-panel")
      .boundingBox();
    expect(finalPanelBox).not.toBeNull();
    if (finalPanelBox) {
      expect(finalPanelBox.y).toBeGreaterThanOrEqual(0);
    }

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
  });
});
