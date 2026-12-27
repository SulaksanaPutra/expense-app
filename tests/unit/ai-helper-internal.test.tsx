import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  HelperChatRequest,
  HelperChatResponse,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_FALLBACK_REASON,
  HELPER_INTERNAL_TURN_STATUS,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  HELPER_RESPONSE_SOURCE,
  MEMBER_ROLE,
  SETTLEMENT_STATUS,
} from "@/types";
import {
  isHelperLiveCooldownActive,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperCooldownState,
} from "@/components/shell/utils/ai-helper-client";
import { advanceEditFlow } from "@/components/shell/utils/ai-helper-edit-flow";
import {
  generateInternalHelperReply,
  generateInternalHelperTurn,
} from "@/components/shell/utils/ai-helper-internal";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const EXPENSE_ID_1 = "33333333-3333-4333-8333-333333333333";
const SETTLEMENT_ID_1 = "44444444-4444-4444-8444-444444444444";
const SETTLEMENT_ID_2 = "55555555-5555-4555-8555-555555555555";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.DASHBOARD,
    pathname: "/dashboard",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apt 4B Roommates",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [
      { label: "Net Balance", value: "+$42.50" },
      { label: "Cycle Spend", value: "$310.00" },
    ],
    activeFilterSummary: "Status: Active",
    groups: [{ id: GROUP_ID, name: "Apt 4B Roommates", status: "ACTIVE" }],
    expenses: [
      { id: EXPENSE_ID_1, description: "Groceries", amountCents: 4250 },
    ],
    settlements: [],
    settlementHandles: [],
    ...overrides,
  };
}

function makeRequest(
  message: string,
  snapshotOverrides: Partial<HelperPageSnapshotRequest> = {},
): HelperChatRequest {
  return {
    message,
    pageSnapshot: makeSnapshot(snapshotOverrides),
    history: [],
  };
}

function assertPlainLanguage(text: string): void {
  expect(text).not.toContain("•");
  expect(text).not.toContain("·");
  expect(text).not.toContain("Loaded context");
  expect(text).not.toContain("Role ADMIN");
  expect(text).not.toContain("(ACTIVE)");
}

describe("generateInternalHelperTurn and generateInternalHelperReply", () => {
  describe("discriminated outcomes and EXPLAIN_RE removal", () => {
    it.each([
      "Explain this page",
      "overview",
      "explain balances",
      "summary",
      "why is my balance higher",
      "blargh fizzbuzz unknown query",
    ])("returns UNRECOGNIZED for free-form chatbox prompt: %s", (prompt) => {
      const outcome = generateInternalHelperTurn(makeRequest(prompt));

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED);
      expect(outcome.summaryForHandoff).toBeNull();
      expect(outcome.result.nextSession).toBeNull();
      expect(outcome.result.promptMeta).toBeNull();
      expect(outcome.result.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(outcome.result.reply.message).toContain(
        "I did not catch that request",
      );
      expect(outcome.result.reply.actionProposal).toBeNull();
      assertPlainLanguage(outcome.result.reply.message);
    });

    it.each([
      "Show spending trends for next quarter",
      "compare month over month",
      "forecast my expenses",
    ])("returns OUT_OF_SCOPE for analytical prompt: %s", (prompt) => {
      const outcome = generateInternalHelperTurn(makeRequest(prompt));

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.OUT_OF_SCOPE);
      expect(outcome.summaryForHandoff).toBeNull();
      expect(outcome.result.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(outcome.result.reply.message).toContain(
        "I did not catch that request",
      );
    });

    it("keeps generateInternalHelperReply backwards compatible", () => {
      const reply = generateInternalHelperReply(
        makeRequest("blargh fizzbuzz unknown query"),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toContain("I did not catch that request");
      expect(reply.actionProposal).toBeNull();
      assertPlainLanguage(reply.message);
    });
  });

  describe("safety and boundary guards", () => {
    it.each([
      "delete my account",
      "delete this group",
      "delete the expense",
      "remove a member",
      "revoke all sessions",
      "DELETE_GROUP",
    ])("declines danger-zone request with HANDLED status: %s", (prompt) => {
      const outcome = generateInternalHelperTurn(makeRequest(prompt));
      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.summaryForHandoff).toBe(outcome.result.reply.message);
      expect(outcome.result.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(outcome.result.reply.message).toContain("cannot be run here");
      expect(outcome.result.reply.actionProposal).toBeNull();
      assertPlainLanguage(outcome.result.reply.message);
    });

    it("redirects report/export requests to /reports preserving group and cycle", () => {
      const outcome = generateInternalHelperTurn(
        makeRequest("export csv report for this month"),
      );

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL,
      );
      expect(outcome.result.reply.redirectProposal?.targetPageId).toBe(
        HELPER_PAGE_ID.REPORTS,
      );
      expect(outcome.result.reply.redirectProposal?.targetPath).toBe(
        `/reports?group=${GROUP_ID}&cycle=2026-12`,
      );
    });

    it("declines admin-only actions when currentUserRole is MEMBER", () => {
      const outcome = generateInternalHelperTurn(
        makeRequest("close the billing cycle", {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
          currentUserRole: MEMBER_ROLE.MEMBER,
        }),
      );

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(outcome.result.reply.message).toContain("requires a group Admin");
      expect(outcome.result.reply.actionProposal).toBeNull();
    });

    it("declines mutating requests on an archived group on non-settings pages", () => {
      const outcome = generateInternalHelperTurn(
        makeRequest('Add expense "Coffee" $5.00', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          activeGroupStatus: GROUP_STATUS.ARCHIVED,
        }),
      );

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(outcome.result.reply.message).toContain("archived and read-only");
      expect(outcome.result.reply.actionProposal).toBeNull();
    });

    it("exempts SETTINGS page from archived-group mutation guard", () => {
      const handleOutcome = generateInternalHelperTurn(
        makeRequest("Add Venmo handle @alex-smith default", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
          activeGroupStatus: GROUP_STATUS.ARCHIVED,
        }),
      );

      expect(handleOutcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(handleOutcome.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(handleOutcome.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
      );

      const settingsOutcome = generateInternalHelperTurn(
        makeRequest(
          "Enable SMS nudges and set default split method to PERCENTAGE",
          {
            pageId: HELPER_PAGE_ID.SETTINGS,
            pathname: "/settings",
            activeGroupStatus: GROUP_STATUS.ARCHIVED,
          },
        ),
      );

      expect(settingsOutcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(settingsOutcome.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(settingsOutcome.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      );
    });

    it("declines direct expense edit on a locked cycle", () => {
      const outcome = generateInternalHelperTurn(
        makeRequest("edit the groceries expense", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          isCycleLocked: true,
        }),
      );

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(outcome.result.reply.message).toContain("locked");
      expect(outcome.result.reply.message).toContain("adjustment");
      assertPlainLanguage(outcome.result.reply.message);
    });
  });

  describe("delegation to guided and edit-row flows", () => {
    it("starts CREATE_EXPENSE guided flow with HANDLED status and clean fieldLabel", () => {
      const outcome = generateInternalHelperTurn(
        makeRequest("Add a shared expense", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.nextSession?.action).toBe("CREATE_EXPENSE");
      expect(outcome.result.promptMeta?.inputKind).toBe("text");
      expect(outcome.result.promptMeta?.fieldLabel).toBe(
        "Merchant or description",
      );
      assertPlainLanguage(outcome.result.reply.message);
    });

    it("routes complex multi-clause natural-language expense prompts to live AI (UNRECOGNIZED) while keeping a safe All-Groups guided fallback", () => {
    const req = makeRequest(
      "create me new expense for groceries, the merchant name is Jhon wick",
      {
        pageId: "expenses",
        activeGroupId: null,
        activeGroupName: null,
        groups: [
          { id: GROUP_ID, name: "Trip to Bali", status: "ACTIVE" },
        ],
      },
    );
    const outcome = generateInternalHelperTurn(req, null);
    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED);
    expect(outcome.result.nextSession?.action).toBe("CREATE_EXPENSE");
    expect(outcome.result.nextSession?.stepIndex).toBe(-1);
    expect(outcome.result.promptMeta?.fieldLabel).toBe("Split group");
  });

  it("delegates Edit an expense to EDIT_EXPENSE edit-row flow and advances search step", () => {
      const snapshotOverrides: Partial<HelperPageSnapshotRequest> = {
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
      };
      const s0 = generateInternalHelperTurn(
        makeRequest("Edit an expense", snapshotOverrides),
      );

      expect(s0.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(s0.result.nextSession?.action).toBe("EDIT_EXPENSE");
      expect(s0.result.promptMeta?.inputKind).toBe("text");
      assertPlainLanguage(s0.result.reply.message);

      const s1 = generateInternalHelperTurn(
        makeRequest("groceries", snapshotOverrides),
        s0.result.nextSession,
      );
      expect(s1.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(s1.result.nextSession?.action).toBe("EDIT_EXPENSE");
      expect(s1.result.nextSession?.stepIndex).toBe(1);
      expect(s1.result.promptMeta?.inputKind).toBe("select");
      expect(s1.result.promptMeta?.options).toHaveLength(1);
    });

    it("delegates Edit a group to EDIT_GROUP edit-row flow", () => {
      const outcome = generateInternalHelperTurn(
        makeRequest("Edit a group", {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
        }),
      );

      expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(outcome.result.nextSession?.action).toBe("EDIT_GROUP");
      expect(outcome.result.promptMeta?.inputKind).toBe("text");
      assertPlainLanguage(outcome.result.reply.message);
    });

    it("proposes CREATE_EXPENSE, CREATE_GROUP, ADD_SETTLEMENT_HANDLE, UPDATE_USER_SETTINGS, and CONFIRM_SETTLEMENT", () => {
      const expense = generateInternalHelperTurn(
        makeRequest('Add expense "Team dinner" $45', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );
      expect(expense.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(expense.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(expense.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.CREATE_EXPENSE,
      );

      const group = generateInternalHelperTurn(
        makeRequest('Create group "Bali Trip" USD anchor 1 equal trip', {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
        }),
      );
      expect(group.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(group.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(group.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.CREATE_GROUP,
      );

      const handle = generateInternalHelperTurn(
        makeRequest("Add Venmo handle @alex-smith default", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
      );
      expect(handle.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(handle.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(handle.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
      );

      const settings = generateInternalHelperTurn(
        makeRequest(
          "Enable SMS nudges and set default split method to PERCENTAGE",
          {
            pageId: HELPER_PAGE_ID.SETTINGS,
            pathname: "/settings",
          },
        ),
      );
      expect(settings.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(settings.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(settings.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      );

      const settlement = generateInternalHelperTurn(
        makeRequest("Confirm the settlement $25.00", {
          pageId: HELPER_PAGE_ID.DASHBOARD,
          pathname: "/dashboard",
          settlements: [
            {
              id: SETTLEMENT_ID_1,
              groupId: GROUP_ID,
              amountCents: 2500,
              status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
            },
            {
              id: SETTLEMENT_ID_2,
              groupId: GROUP_ID,
              amountCents: 5000,
              status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
            },
          ],
        }),
      );
      expect(settlement.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
      expect(settlement.result.reply.kind).toBe(
        HELPER_RESPONSE_KIND.ACTION_PROPOSAL,
      );
      expect(settlement.result.reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
      );
    });
  });

  describe("domain Q&A templates", () => {
    it.each([
      {
        prompt: "What split modes are supported?",
        expectedSnippet: "Equal splits",
      },
      { prompt: "How do locked cycles work?", expectedSnippet: "frozen" },
      {
        prompt: "Explain debt simplification",
        expectedSnippet: "smallest set",
      },
      {
        prompt: "Why is my settlement pending confirmation?",
        expectedSnippet: "pending",
      },
      { prompt: "What is the anchor day?", expectedSnippet: "1 to 28" },
      {
        prompt: "What can the offline internal helper do?",
        expectedSnippet: "offline",
      },
    ])(
      "answers domain question cleanly with HANDLED status: $prompt",
      ({ prompt, expectedSnippet }) => {
        const outcome = generateInternalHelperTurn(makeRequest(prompt));
        expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
        expect(outcome.summaryForHandoff).toBe(outcome.result.reply.message);
        expect(outcome.result.reply.kind).toBe(
          HELPER_RESPONSE_KIND.EXPLANATION,
        );
        expect(outcome.result.reply.message.toLowerCase()).toContain(
          expectedSnippet.toLowerCase(),
        );
        assertPlainLanguage(outcome.result.reply.message);
      },
    );
  });
});

describe("sendHelperChatMessage and cooldown helpers", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    resetHelperLiveCooldown();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    resetHelperLiveCooldown();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("short-circuits fetch when offline and records OFFLINE cooldown", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    const result = await sendHelperChatMessage({
      request: makeRequest("Explain this page"),
      isOnline: () => false,
      now: () => 1_000,
      cooldownMs: 60_000,
      cooldownState,
    });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
      expect(result.fallbackReason).toBe(HELPER_FALLBACK_REASON.OFFLINE);
    }
    expect(isHelperLiveCooldownActive(30_000, cooldownState)).toBe(true);
    expect(isHelperLiveCooldownActive(62_000, cooldownState)).toBe(false);
  });

  it("bypasses active cooldown on forceLive retry and clears cooldown on 200", async () => {
    const liveBody: HelperChatResponse = {
      data: {
        kind: HELPER_RESPONSE_KIND.EXPLANATION,
        message: "Live Gemini answer.",
        capabilities: [],
        followUpChips: [],
        actionProposal: null,
        actionPreviewFields: [],
        redirectProposal: null,
      },
    };
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify(liveBody), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const cooldownState: HelperCooldownState = {
      untilMs: 999_999,
      reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
    };

    const cached = await sendHelperChatMessage({
      request: makeRequest("explain balances"),
      isOnline: () => true,
      now: () => 1_000,
      cooldownState,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cached.ok && cached.responseSource).toBe(
      HELPER_RESPONSE_SOURCE.INTERNAL,
    );

    const retried = await sendHelperChatMessage({
      request: makeRequest("explain balances"),
      forceLive: true,
      isOnline: () => true,
      now: () => 2_000,
      cooldownState,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(retried.ok).toBe(true);
    if (retried.ok) {
      expect(retried.responseSource).toBe(HELPER_RESPONSE_SOURCE.GEMINI);
      expect(retried.fallbackReason).toBeNull();
    }
    expect(isHelperLiveCooldownActive(2_000, cooldownState)).toBe(false);
  });

  it("uses lastInspectedElement expenseId and groupId when editing from All Groups", () => {
    const request: HelperChatRequest = {
      message: "edit the merchant name into jhon wick",
      pageSnapshot: makeSnapshot({
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
        activeGroupId: null,
        activeGroupName: null,
        expenses: [
          {
            id: EXPENSE_ID_1,
            groupId: GROUP_ID,
            description: "popo sinajuntak",
            amountCents: 2000,
          },
        ],
      }),
      history: [],
      handoffContext: {
        lastInspectedElement: {
          label: "Expense Row",
          kind: "row",
          explanation: "This row is the $20.00 expense.",
          expenseId: EXPENSE_ID_1,
          groupId: GROUP_ID,
        },
      },
    };

    const outcome = generateInternalHelperTurn(request);

    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.UNRECOGNIZED);
    expect(outcome.result.reply.message).toContain("popo sinajuntak");
    expect(outcome.result.reply.message).not.toContain(
      "Select a specific split group first",
    );
    expect(outcome.result.nextSession).not.toBeNull();
    if (!outcome.result.nextSession) return;

    expect(outcome.result.nextSession.action).toBe("EDIT_EXPENSE");
    expect(outcome.result.nextSession.values.expenseId).toBe(EXPENSE_ID_1);
    expect(outcome.result.nextSession.values.groupId).toBe(GROUP_ID);

    const fieldStep = advanceEditFlow(
      { ...outcome.result.nextSession, action: "EDIT_EXPENSE" },
      "description",
      request.pageSnapshot,
    );
    expect(fieldStep.nextSession).not.toBeNull();
    if (!fieldStep.nextSession) return;

    const finalStep = advanceEditFlow(
      fieldStep.nextSession,
      "jhon wick",
      request.pageSnapshot,
    );
    expect(finalStep.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(finalStep.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.UPDATE_EXPENSE,
    );
    expect(finalStep.reply.actionProposal?.targetEndpoint).toContain(
      EXPENSE_ID_1,
    );
    expect(finalStep.reply.actionProposal?.payloadJson).toContain(GROUP_ID);
    expect(finalStep.reply.actionProposal?.payloadJson).toContain("jhon wick");
  });
});
