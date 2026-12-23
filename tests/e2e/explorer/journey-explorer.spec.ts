import { expect, test, type Page } from "../helpers/error-guard";
import {
  authenticateE2EUser,
  createGroupViaApi,
  deleteGroupViaApi,
  suppressOnboarding,
} from "../helpers/demo-auth";
import {
  buildReproducerReport,
  evaluatePersistenceOracle,
  evaluateRoutingOracle,
  evaluateSlotPreservationOracle,
  evaluateTerminalOutcomeOracle,
} from "./oracles";
import { generateHypotheses } from "./scenarios";
import type {
  JourneyHypothesis,
  JourneyStepRecord,
  NetworkEvent,
  OracleResult,
} from "./types";

const EXPLORER_SEED = Number.parseInt(process.env.EXPLORER_SEED ?? "42", 10);
const EXPLORER_LIMIT = Number.parseInt(process.env.EXPLORER_LIMIT ?? "4", 10);
const USE_LIVE_AI = process.env.EXPLORER_LIVE_AI === "true";
const RUN_ID = `${Date.now()}`;
const E2E_PREFIX = `[E2E-explorer-${RUN_ID}]`;

const sampledHypotheses = generateHypotheses({
  seed: Number.isFinite(EXPLORER_SEED) ? EXPLORER_SEED : 42,
  limit: Number.isFinite(EXPLORER_LIMIT) ? EXPLORER_LIMIT : 4,
  includeCanonicalBugFirst: true,
});

function buildRouteUrl(
  hypothesis: JourneyHypothesis,
  groupIdByScope: Record<string, string>,
): string {
  const params = new URLSearchParams();
  if (hypothesis.entryState.scope !== "all-groups") {
    const resolvedId = groupIdByScope[hypothesis.entryState.scope];
    if (resolvedId) {
      params.set("group", resolvedId);
    }
  }
  if (hypothesis.entryState.cycle) {
    params.set("cycle", hypothesis.entryState.cycle);
  }
  const qs = params.toString();
  return qs ? `${hypothesis.entryState.pageId}?${qs}` : hypothesis.entryState.pageId;
}

function buildDemoHelperChatResponse(
  hypothesis: JourneyHypothesis,
  groupIds: { usdGroupId: string; eurGroupId: string },
) {
  if (hypothesis.expectsGuardOutcome) {
    const guardMessage =
      hypothesis.entryState.scope === "archived-group"
        ? "This group is archived and read-only, so changes cannot be proposed right now."
        : "This billing cycle is locked, so new expenses cannot be created right now.";
    return {
      data: {
        kind: "EXPLANATION",
        message: guardMessage,
        capabilities: [],
        followUpChips: [],
        actionProposal: null,
        actionPreviewFields: [],
        redirectProposal: null,
      },
    };
  }

  const useEur =
    hypothesis.entryState.scope === "non-usd-group" ||
    hypothesis.perturbation === "switch-group-mid-flow";
  const targetGroupId = useEur ? groupIds.eurGroupId : groupIds.usdGroupId;
  const currency = useEur ? "EUR" : "USD";
  const merchant = hypothesis.expectedSlots.merchant ?? "Demo Merchant";
  const category = hypothesis.expectedSlots.category ?? "Groceries";
  const parsedAmount = Number.parseFloat(
    (hypothesis.expectedSlots.amount ?? "25").replace(/[^0-9.]/g, ""),
  );
  const amountCents = Math.round(
    (Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 25) * 100,
  );
  const expenseDate = hypothesis.expectedSlots.date ?? "2026-11-12";
  const amountDisplay = `${(amountCents / 100).toFixed(2)} ${currency}`;

  const payload = {
    groupId: targetGroupId,
    description: merchant,
    category,
    expenseDate,
    amountCents,
    currency,
    splitMethod: "EQUAL",
  };
  const previewFields = [
    { label: "Merchant", value: merchant },
    { label: "Category", value: category },
    { label: "Amount", value: amountDisplay },
    { label: "Date", value: expenseDate },
  ];

  return {
    data: {
      kind: "ACTION_PROPOSAL",
      message: `Prepared ${category} expense for ${merchant} (${amountDisplay}). Confirm below to save.`,
      capabilities: [],
      followUpChips: [],
      actionProposal: {
        actionType: "CREATE_EXPENSE",
        title: `Create expense: ${merchant}`,
        targetMethod: "POST",
        targetEndpoint: "/api/expenses",
        confirmLabel: "Create expense",
        payloadJson: JSON.stringify(payload),
        previewFields,
      },
      actionPreviewFields: previewFields,
      redirectProposal: null,
    },
  };
}

function attachNetworkRecorder(page: Page, trace: NetworkEvent[]): () => void {
  const onResponse = async (res: import("@playwright/test").Response) => {
    const url = res.url();
    if (!url.includes("/api/")) return;
    const entry: NetworkEvent = {
      url,
      method: res.request().method(),
      status: res.status(),
      responseBodySnippet: "",
      timestampMs: Date.now(),
    };
    trace.push(entry);
    try {
      const contentType = res.headers()["content-type"] ?? "";
      if (contentType.includes("application/json")) {
        entry.responseBodySnippet = (await res.text()).slice(0, 500);
      }
    } catch {
      entry.responseBodySnippet = "";
    }
  };

  page.on("response", onResponse);
  return () => {
    page.off("response", onResponse);
  };
}

async function applyPerturbation(
  page: Page,
  hypothesis: JourneyHypothesis,
  steps: JourneyStepRecord[],
  alternateGroupId: string,
): Promise<string> {
  let activeUtterance = hypothesis.utterance;

  if (hypothesis.perturbation === "cancel-and-restart") {
    const cancelBtn = page.getByTestId("floating-ai-helper-cancel-action");
    if (await cancelBtn.isVisible().catch(() => false)) {
      await cancelBtn.click();
      steps.push({ action: "cancel-action", timestampMs: Date.now() });
    }
    activeUtterance = hypothesis.followUpUtterances?.[0] ?? hypothesis.utterance;
    await page.getByTestId("floating-ai-helper-input").fill(activeUtterance);
    await page.getByTestId("floating-ai-helper-send").click();
    steps.push({
      action: "restart-after-cancel",
      input: activeUtterance,
      timestampMs: Date.now(),
    });
  } else if (hypothesis.perturbation === "switch-group-mid-flow") {
    if (alternateGroupId) {
      await page.goto(
        `${hypothesis.entryState.pageId}?group=${alternateGroupId}&cycle=${hypothesis.entryState.cycle ?? "2026-11"}`,
        { waitUntil: "networkidle" },
      );
      await page.getByTestId("floating-ai-helper-launcher").click();
      await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();
      await page.getByTestId("floating-ai-helper-input").fill(activeUtterance);
      await page.getByTestId("floating-ai-helper-send").click();
      steps.push({
        action: "switch-group-mid-flow",
        url: page.url(),
        input: activeUtterance,
        timestampMs: Date.now(),
      });
    }
  } else if (hypothesis.perturbation === "close-reopen-panel") {
    const launcher = page.getByTestId("floating-ai-helper-launcher");
    await launcher.click();
    await launcher.click();
    await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();
    steps.push({ action: "close-reopen-panel", timestampMs: Date.now() });
  } else if (hypothesis.perturbation === "reload-mid-flow") {
    await page.reload({ waitUntil: "networkidle" });
    await page.getByTestId("floating-ai-helper-launcher").click();
    await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();
    await page.getByTestId("floating-ai-helper-input").fill(activeUtterance);
    await page.getByTestId("floating-ai-helper-send").click();
    steps.push({
      action: "reload-mid-flow",
      url: page.url(),
      input: activeUtterance,
      timestampMs: Date.now(),
    });
  } else if (hypothesis.perturbation === "abort-in-flight") {
    activeUtterance = hypothesis.followUpUtterances?.[0] ?? hypothesis.utterance;
    await page.getByTestId("floating-ai-helper-input").fill(activeUtterance);
    await page.getByTestId("floating-ai-helper-send").click();
    steps.push({
      action: "resend-after-abort",
      input: activeUtterance,
      timestampMs: Date.now(),
    });
  }

  return activeUtterance;
}

test.describe("Playwright Journey Explorer — Seeded Oracle Verification", () => {
  let userId = "";
  let usdGroupId = "";
  let eurGroupId = "";
  let archivedGroupId = "";

  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    userId = (await authenticateE2EUser(page, "seeded")).userId;
    const usdGroup = await createGroupViaApi(page, {
      name: `${E2E_PREFIX} USD Group`,
      baseCurrency: "USD",
      operationalBudgetCents: 250000,
    });
    usdGroupId = usdGroup.id;
    const eurGroup = await createGroupViaApi(page, {
      name: `${E2E_PREFIX} EUR Group`,
      baseCurrency: "EUR",
      operationalBudgetCents: 200000,
    });
    eurGroupId = eurGroup.id;
    const archivedGroup = await createGroupViaApi(page, {
      name: `${E2E_PREFIX} Archived Group`,
      baseCurrency: "USD",
      operationalBudgetCents: 150000,
    });
    archivedGroupId = archivedGroup.id;
    await deleteGroupViaApi(page, archivedGroupId);
    await context.close();
  });

  test.afterAll(async ({ browser }) => {
    const context = await browser.newContext();
    const page = await context.newPage();
    await authenticateE2EUser(page, "seeded");
    if (usdGroupId) await deleteGroupViaApi(page, usdGroupId);
    if (eurGroupId) await deleteGroupViaApi(page, eurGroupId);
    await context.close();
  });

  for (const hypothesis of sampledHypotheses) {
    test(`[seed=${EXPLORER_SEED}] ${hypothesis.id}: ${hypothesis.title}`, async ({
      page,
      errorGuard,
    }, testInfo) => {
      errorGuard.allow404Url(/\/api\/settlements\?/);
      errorGuard.allow404Url(/\/api\/notifications(?:\?|$)/);
      errorGuard.allow404Url(/\/api\/reminders(?:\?|$)/);

      await authenticateE2EUser(page, "seeded");
      await suppressOnboarding(page, userId);

      const networkTrace: NetworkEvent[] = [];
      const steps: JourneyStepRecord[] = [];
      const detachRecorder = attachNetworkRecorder(page, networkTrace);

      const groupIdByScope: Record<string, string> = {
        "usd-group": usdGroupId,
        "non-usd-group": eurGroupId,
        "locked-cycle": usdGroupId,
        "archived-group": archivedGroupId,
      };

      const entryUrl = buildRouteUrl(hypothesis, groupIdByScope);

      let abortedOnce = false;
      if (!USE_LIVE_AI || hypothesis.perturbation === "abort-in-flight") {
        await page.route("**/api/ai-helper/chat", async (route) => {
          if (hypothesis.perturbation === "abort-in-flight" && !abortedOnce) {
            abortedOnce = true;
            networkTrace.push({
              url: route.request().url(),
              method: route.request().method(),
              status: 0,
              aborted: true,
              timestampMs: Date.now(),
            });
            await route.abort("aborted");
            return;
          }
          if (!USE_LIVE_AI) {
            await route.fulfill({
              status: 200,
              contentType: "application/json",
              body: JSON.stringify(
                buildDemoHelperChatResponse(hypothesis, {
                  usdGroupId,
                  eurGroupId,
                }),
              ),
            });
            return;
          }
          await route.continue();
        });
      }

      try {
        await page.goto(entryUrl, { waitUntil: "networkidle" });
        steps.push({
          action: "navigate",
          url: page.url(),
          timestampMs: Date.now(),
        });

        await page.getByTestId("floating-ai-helper-launcher").click();
        await expect(page.getByTestId("floating-ai-helper-panel")).toBeVisible();
        steps.push({ action: "open-panel", timestampMs: Date.now() });

        await page
          .getByTestId("floating-ai-helper-input")
          .fill(hypothesis.utterance);
        await page.getByTestId("floating-ai-helper-send").click();
        steps.push({
          action: "send-utterance",
          input: hypothesis.utterance,
          timestampMs: Date.now(),
        });

        await page.waitForTimeout(800);
        await applyPerturbation(page, hypothesis, steps, eurGroupId);

        const confirmationCtrl = page.getByTestId(
          "ai-helper-controller-confirmation",
        );
        if (!hypothesis.expectsGuardOutcome) {
          await confirmationCtrl
            .waitFor({ state: "visible", timeout: 5000 })
            .catch(() => {});
        } else {
          await page.waitForTimeout(800);
        }

        const panel = page.getByTestId("floating-ai-helper-panel");
        const panelText = (await panel.textContent().catch(() => "")) ?? "";
        const hasActionProposal = await confirmationCtrl
          .isVisible()
          .catch(() => false);
        const hasRedirectProposal = await page
          .getByTestId("floating-ai-helper-redirect-link")
          .isVisible()
          .catch(() => false);
        const sawSplitGroupStep = await page
          .getByTestId("ai-helper-controller-guided")
          .isVisible()
          .catch(() => false);

        const directMutationResponses: NetworkEvent[] = [];
        if (hasActionProposal && !hypothesis.expectsGuardOutcome) {
          const confirmBtn = page.getByTestId(
            "floating-ai-helper-confirm-action",
          );
          if (await confirmBtn.isVisible().catch(() => false)) {
            const mutationWait = page
              .waitForResponse(
                (res) =>
                  ["POST", "PUT", "PATCH", "DELETE"].includes(
                    res.request().method().toUpperCase(),
                  ) &&
                  (res.url().includes("/api/expenses") ||
                    res.url().includes("/api/groups")),
                { timeout: 10_000 },
              )
              .catch(() => null);
            await confirmBtn.click();
            const mutationRes = await mutationWait;
            if (mutationRes) {
              directMutationResponses.push({
                url: mutationRes.url(),
                method: mutationRes.request().method(),
                status: mutationRes.status(),
                responseBodySnippet: (
                  await mutationRes.text().catch(() => "")
                ).slice(0, 500),
                timestampMs: Date.now(),
              });
            }
            steps.push({ action: "confirm-action", timestampMs: Date.now() });
          }
        }

        const tracedMutationResponses = networkTrace.filter(
          (evt) =>
            ["POST", "PUT", "PATCH", "DELETE"].includes(
              evt.method.toUpperCase(),
            ) &&
            (evt.url.includes("/api/expenses") ||
              evt.url.includes("/api/groups")),
        );
        const mutationResponses =
          directMutationResponses.length > 0
            ? directMutationResponses
            : tracedMutationResponses;

        const oracleResults: OracleResult[] = [
          evaluateRoutingOracle(hypothesis, networkTrace, {
            allowSplitGroupStepFallback:
              hypothesis.entryState.scope === "all-groups",
            sawSplitGroupStep,
          }),
          evaluateSlotPreservationOracle(hypothesis, panelText),
          evaluateTerminalOutcomeOracle(hypothesis, panelText, {
            hasActionProposal,
            hasRedirectProposal,
          }),
          evaluatePersistenceOracle(hypothesis, mutationResponses, {
            foundAfterReload: mutationResponses.some(
              (r) => !r.aborted && r.status >= 200 && r.status < 300,
            ),
          }),
        ];

        const failedOracles = oracleResults.filter((r) => !r.passed);
        if (failedOracles.length > 0) {
          const report = buildReproducerReport({
            seed: Number.isFinite(EXPLORER_SEED) ? EXPLORER_SEED : 42,
            hypothesis,
            steps,
            networkTrace,
            oracleResults,
          });
          await testInfo.attach(`reproducer-${hypothesis.id}.json`, {
            body: JSON.stringify(report, null, 2),
            contentType: "application/json",
          });
        }

        expect(
          failedOracles,
          `Journey ${hypothesis.id} failed oracle(s): ${failedOracles.map((f) => `${f.oracle}: ${f.reason}`).join(" | ")}`,
        ).toEqual([]);
      } finally {
        detachRecorder();
      }
    });
  }
});
