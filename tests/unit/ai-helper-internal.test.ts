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
  HELPER_MESSAGES,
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
import {
  generateInternalHelperReply,
  generateInternalHelperTurn,
} from "@/components/shell/utils/ai-helper-internal";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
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
    activeFilterSummary: "Status: Active · Cycle: 2026-12",
    groups: [{ id: GROUP_ID, name: "Apt 4B Roommates", status: "ACTIVE" }],
    expenses: [],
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

describe("generateInternalHelperReply", () => {
  describe("operational page explanations", () => {
    it.each([
      { pageId: HELPER_PAGE_ID.DASHBOARD, pathname: "/dashboard", label: "Dashboard" },
      { pageId: HELPER_PAGE_ID.EXPENSES, pathname: "/expenses", label: "Expenses" },
      { pageId: HELPER_PAGE_ID.SPLIT_GROUPS, pathname: "/split-groups", label: "Split Groups" },
      { pageId: HELPER_PAGE_ID.SETTINGS, pathname: "/settings", label: "Settings" },
    ])(
      "explains %s with visible KPIs, active filters, and entity counts",
      ({ pageId, pathname, label }) => {
        const reply = generateInternalHelperReply(
          makeRequest("Explain this page", {
            pageId,
            pathname,
            expenses: [
              {
                id: SETTLEMENT_ID_1,
                description: "Groceries",
                amountCents: 4250,
              },
            ],
            settlements: [
              {
                id: SETTLEMENT_ID_2,
                groupId: GROUP_ID,
                amountCents: 2500,
                status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
              },
            ],
            settlementHandles: [
              {
                id: SETTLEMENT_ID_1,
                provider: "VENMO",
                handle: "@alex",
              },
            ],
          }),
        );

        expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
        expect(reply.message).toContain(label);
        expect(reply.message).toContain("Apt 4B Roommates (ACTIVE)");
        expect(reply.message).toContain("Cycle 2026-12 (open)");
        expect(reply.message).toContain("Currency USD");
        expect(reply.message).toContain("Role ADMIN");
        expect(reply.message).toContain("Net Balance: +$42.50");
        expect(reply.message).toContain("Cycle Spend: $310.00");
        expect(reply.message).toContain("Status: Active · Cycle: 2026-12");
        expect(reply.message).toContain("1 group(s)");
        expect(reply.message).toContain("1 expense(s)");
        expect(reply.message).toContain("1 settlement(s) (1 pending)");
        expect(reply.message).toContain("1 payout handle(s)");
        expect(reply.followUpChips.length).toBeGreaterThan(0);
      },
    );

    it("handles all-groups view with null activeGroupName", () => {
      const reply = generateInternalHelperReply(
        makeRequest("overview", {
          activeGroupId: null,
          activeGroupName: null,
          activeGroupStatus: null,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toContain("All groups");
    });

    it("returns strict unrecognized message for unknown top-level prompts instead of page overview", () => {
      const reply = generateInternalHelperReply(
        makeRequest("blargh fizzbuzz unknown query"),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message.toLowerCase()).toContain("couldn't understand");
      expect(reply.actionProposal).toBeNull();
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
    ])("declines danger-zone request: %s", (prompt) => {
      const reply = generateInternalHelperReply(makeRequest(prompt));
      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toBe(HELPER_MESSAGES.DANGER_ZONE_DECLINE);
      expect(reply.actionProposal).toBeNull();
    });

    it("redirects report/export requests to /reports preserving group and cycle", () => {
      const reply = generateInternalHelperReply(
        makeRequest("export csv report for this month"),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
      expect(reply.message).toBe(HELPER_MESSAGES.REPORTS_REDIRECT_MESSAGE);
      expect(reply.redirectProposal).toEqual({
        targetPageId: HELPER_PAGE_ID.REPORTS,
        targetPath: `/reports?group=${GROUP_ID}&cycle=2026-12`,
        label: "Open Reports →",
        reason: HELPER_MESSAGES.REPORTS_REDIRECT_REASON,
      });
    });

    it("declines admin-only actions when currentUserRole is MEMBER", () => {
      const reply = generateInternalHelperReply(
        makeRequest("close the billing cycle", {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
          currentUserRole: MEMBER_ROLE.MEMBER,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toBe(HELPER_MESSAGES.ADMIN_ROLE_DECLINE);
      expect(reply.actionProposal).toBeNull();
    });

    it("declines mutating requests on an archived group", () => {
      const reply = generateInternalHelperReply(
        makeRequest('Add expense "Coffee" $5.00', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          activeGroupStatus: GROUP_STATUS.ARCHIVED,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toBe(HELPER_MESSAGES.ARCHIVED_GROUP_DECLINE);
      expect(reply.actionProposal).toBeNull();
    });

    it("declines direct expense edit on a locked cycle and suggests adjustment", () => {
      const reply = generateInternalHelperReply(
        makeRequest("edit the groceries expense", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          isCycleLocked: true,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toBe(HELPER_MESSAGES.LOCKED_EXPENSE_DECLINE);
      expect(reply.followUpChips).toEqual([
        HELPER_MESSAGES.LOCKED_CHIP_ADJUST,
        HELPER_MESSAGES.LOCKED_CHIP_EXPLAIN,
      ]);
    });
  });

  describe("cross-page redirects", () => {
    it("redirects settlement intent from /expenses to /dashboard preserving params", () => {
      const reply = generateInternalHelperReply(
        makeRequest("record a settlement", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
      expect(reply.redirectProposal?.targetPageId).toBe(HELPER_PAGE_ID.DASHBOARD);
      expect(reply.redirectProposal?.targetPath).toBe(
        `/dashboard?group=${GROUP_ID}&cycle=2026-12`,
      );
    });

    it("redirects expense intent from /dashboard to /expenses preserving params", () => {
      const reply = generateInternalHelperReply(
        makeRequest("add an expense for lunch", {
          pageId: HELPER_PAGE_ID.DASHBOARD,
          pathname: "/dashboard",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
      expect(reply.redirectProposal?.targetPageId).toBe(HELPER_PAGE_ID.EXPENSES);
      expect(reply.redirectProposal?.targetPath).toBe(
        `/expenses?group=${GROUP_ID}&cycle=2026-12`,
      );
    });

    it("redirects group intent from /dashboard to /split-groups preserving params", () => {
      const reply = generateInternalHelperReply(
        makeRequest("create a new split group", {
          pageId: HELPER_PAGE_ID.DASHBOARD,
          pathname: "/dashboard",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
      expect(reply.redirectProposal?.targetPageId).toBe(
        HELPER_PAGE_ID.SPLIT_GROUPS,
      );
      expect(reply.redirectProposal?.targetPath).toBe(
        `/split-groups?group=${GROUP_ID}&cycle=2026-12`,
      );
    });

    it("redirects settings intent from /expenses to /settings preserving params", () => {
      const reply = generateInternalHelperReply(
        makeRequest("update my payout handle", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
      expect(reply.redirectProposal?.targetPageId).toBe(HELPER_PAGE_ID.SETTINGS);
      expect(reply.redirectProposal?.targetPath).toBe(
        `/settings?group=${GROUP_ID}&cycle=2026-12`,
      );
    });
  });

  describe("structured action proposals and guided flow entry", () => {
    it("starts Step 1 of CREATE_EXPENSE guided flow when user enters 'Add a shared expense'", () => {
      const turn = generateInternalHelperTurn(
        makeRequest("Add a shared expense", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(turn.nextSession?.action).toBe("CREATE_EXPENSE");
      expect(turn.nextSession?.stepIndex).toBe(0);
      expect(turn.promptMeta?.fieldLabel).toBe("Merchant / Description *");
      expect(turn.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
    });

    it("proposes CREATE_EXPENSE on /expenses with $45 integer dollars and dining category", () => {
      const reply = generateInternalHelperReply(
        makeRequest('Add expense "Team dinner" $45', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.CREATE_EXPENSE,
      );
      expect(reply.actionProposal?.targetMethod).toBe("POST");
      expect(reply.actionProposal?.targetEndpoint).toBe("/api/expenses");
      const payload = JSON.parse(reply.actionProposal?.payloadJson ?? "{}");
      expect(payload).toMatchObject({
        groupId: GROUP_ID,
        description: "Team dinner",
        category: "Dining & Social",
        amountCents: 4500,
      });
    });

    it("parses fractional dollars ($12.50) and classifies groceries", () => {
      const reply = generateInternalHelperReply(
        makeRequest('Add expense "Supermarket produce" $12.50', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      const payload = JSON.parse(reply.actionProposal?.payloadJson ?? "{}");
      expect(payload.amountCents).toBe(1250);
      expect(payload.category).toBe("Groceries");
    });

    it("parses zero-decimal currency (120000 IDR) without multiplying by 100", () => {
      const reply = generateInternalHelperReply(
        makeRequest('Add expense "Airport taxi" 120000 IDR', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          currency: "IDR",
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      const payload = JSON.parse(reply.actionProposal?.payloadJson ?? "{}");
      expect(payload.amountCents).toBe(120000);
      expect(payload.category).toBe("Travel & Fuel");
    });

    it("enters guided CREATE_EXPENSE flow instead of inventing amounts when amount is zero or missing", () => {
      const zeroTurn = generateInternalHelperTurn(
        makeRequest('Add expense "Coffee" $0', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );
      expect(zeroTurn.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(zeroTurn.reply.actionProposal).toBeNull();
      expect(zeroTurn.nextSession?.action).toBe("CREATE_EXPENSE");
      expect(zeroTurn.promptMeta?.fieldLabel).toBe("Merchant / Description *");

      const missingTurn = generateInternalHelperTurn(
        makeRequest('Add expense "Coffee"', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );
      expect(missingTurn.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(missingTurn.reply.actionProposal).toBeNull();
      expect(missingTurn.nextSession?.action).toBe("CREATE_EXPENSE");
      expect(missingTurn.promptMeta?.fieldLabel).toBe("Merchant / Description *");
    });

    it("guides instead of inventing UUIDs when no active group is selected", () => {
      const reply = generateInternalHelperReply(
        makeRequest('Add expense "Dinner" $45', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          activeGroupId: null,
          activeGroupName: null,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.actionProposal).toBeNull();
      expect(reply.message).toContain("Select a specific split group first");
    });

    it("declines CREATE_EXPENSE when cycle is locked", () => {
      const reply = generateInternalHelperReply(
        makeRequest('Add expense "Dinner" $45', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          isCycleLocked: true,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toContain("locked");
    });

    it("proposes CREATE_GROUP on /split-groups and starts guided flow when fields are missing", () => {
      const valid = generateInternalHelperReply(
        makeRequest('Create group "Bali Trip" USD anchor 1 equal trip', {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
        }),
      );
      expect(valid.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(valid.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.CREATE_GROUP,
      );
      expect(JSON.parse(valid.actionProposal?.payloadJson ?? "{}")).toMatchObject(
        {
          name: "Bali Trip",
          category: "TRIP",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          billingCycleAnchorDay: 1,
        },
      );

      const incomplete = generateInternalHelperTurn(
        makeRequest("Create a group", {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
        }),
      );
      expect(incomplete.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(incomplete.reply.actionProposal).toBeNull();
      expect(incomplete.nextSession?.action).toBe("CREATE_GROUP");
      expect(incomplete.promptMeta?.fieldLabel).toBe("Group Name *");
    });

    it("proposes ADD_SETTLEMENT_HANDLE on /settings and starts guided flow when incomplete", () => {
      const valid = generateInternalHelperReply(
        makeRequest("Add Venmo handle @alex-smith default", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
      );
      expect(valid.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(valid.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
      );
      expect(JSON.parse(valid.actionProposal?.payloadJson ?? "{}")).toEqual({
        provider: "VENMO",
        handle: "@alex-smith",
        isDefault: true,
      });

      const incomplete = generateInternalHelperTurn(
        makeRequest("Add payout handle", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
      );
      expect(incomplete.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(incomplete.reply.actionProposal).toBeNull();
      expect(incomplete.nextSession?.action).toBe("ADD_SETTLEMENT_HANDLE");
      expect(incomplete.promptMeta?.fieldLabel).toBe("Provider *");
    });

    it("proposes UPDATE_USER_SETTINGS on /settings for toggles and default split method", () => {
      const reply = generateInternalHelperReply(
        makeRequest("Enable SMS nudges and set default split method to PERCENTAGE", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
      );
      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      );
      expect(JSON.parse(reply.actionProposal?.payloadJson ?? "{}")).toEqual({
        notificationPrefs: {
          smsNudgesOptIn: true,
          defaultSplitMethod: "PERCENTAGE",
        },
      });
    });

    it("proposes CONFIRM_SETTLEMENT on /dashboard when a single pending settlement matches", () => {
      const reply = generateInternalHelperReply(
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

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(reply.actionProposal?.actionType).toBe(
        HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
      );
      expect(reply.actionProposal?.targetEndpoint).toBe(
        `/api/settlements/${SETTLEMENT_ID_1}/confirm`,
      );
    });

    it("starts guided CONFIRM_SETTLEMENT flow when multiple pending settlements exist", () => {
      const turn = generateInternalHelperTurn(
        makeRequest("Confirm the settlement", {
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

      expect(turn.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(turn.reply.actionProposal).toBeNull();
      expect(turn.nextSession?.action).toBe("CONFIRM_SETTLEMENT");
      expect(turn.promptMeta?.options).toHaveLength(2);
    });
  });

  describe("domain Q&A templates", () => {
    it.each([
      {
        prompt: "What split modes are supported?",
        expectedSnippet: "EQUAL divides evenly",
      },
      {
        prompt: "How do locked cycles work?",
        expectedSnippet: "ExpenseAdjustment",
      },
      {
        prompt: "Explain debt simplification",
        expectedSnippet: "minimizes the total number of payments",
      },
      {
        prompt: "Why is my settlement pending confirmation?",
        expectedSnippet: "PENDING_CONFIRMATION",
      },
      {
        prompt: "What is the anchor day?",
        expectedSnippet: "1 and 28",
      },
      {
        prompt: "What can the offline internal helper do?",
        expectedSnippet: "zero network dependency",
      },
    ])("answers domain question: $prompt", ({ prompt, expectedSnippet }) => {
      const reply = generateInternalHelperReply(makeRequest(prompt));
      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toContain(expectedSnippet);
    });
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

  it("falls back to internal reply on HTTP 503 and 500 and activates cooldown", async () => {
    for (const status of [503, 500]) {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              code: "AI_SERVICE_UNAVAILABLE",
              error: "Upstream down",
            }),
            { status, headers: { "Content-Type": "application/json" } },
          ),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      const result = await sendHelperChatMessage({
        request: makeRequest("Explain this page"),
        isOnline: () => true,
        now: () => 5_000,
        cooldownMs: 60_000,
        cooldownState,
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
        expect(result.fallbackReason).toBe(
          HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
        );
      }
      expect(isHelperLiveCooldownActive(10_000, cooldownState)).toBe(true);
    }
  });

  it("falls back with NETWORK_ERROR when fetch rejects", async () => {
    const fetchMock = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    const result = await sendHelperChatMessage({
      request: makeRequest("Explain this page"),
      isOnline: () => true,
      now: () => 1_000,
      cooldownState,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
      expect(result.fallbackReason).toBe(HELPER_FALLBACK_REASON.NETWORK_ERROR);
    }
    expect(isHelperLiveCooldownActive(2_000, cooldownState)).toBe(true);
  });

  it("falls back with TIMEOUT when request exceeds timeoutMs", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("Aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    const pending = sendHelperChatMessage({
      request: makeRequest("Explain this page"),
      isOnline: () => true,
      timeoutMs: 50,
      cooldownState,
    });

    await vi.advanceTimersByTimeAsync(60);
    const result = await pending;

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);
      expect(result.fallbackReason).toBe(HELPER_FALLBACK_REASON.TIMEOUT);
    }
  });

  it("returns warning error WITHOUT falling back on HTTP 429", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            code: "RATE_LIMIT_EXCEEDED",
            error: "Slow down",
          }),
          { status: 429, headers: { "Content-Type": "application/json" } },
        ),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

    const result = await sendHelperChatMessage({
      request: makeRequest("Explain this page"),
      isOnline: () => true,
      cooldownState,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.tone).toBe("warning");
      expect(result.title).toBe("Helper rate limit reached");
      expect(result.description).toBe("Slow down");
    }
    expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
  });

  it.each([401, 403])(
    "returns error WITHOUT falling back on HTTP %s",
    async (status) => {
      const fetchMock = vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Not allowed" }), {
            status,
            headers: { "Content-Type": "application/json" },
          }),
      );
      globalThis.fetch = fetchMock as unknown as typeof fetch;
      const cooldownState: HelperCooldownState = { untilMs: 0, reason: null };

      const result = await sendHelperChatMessage({
        request: makeRequest("Explain this page"),
        isOnline: () => true,
        cooldownState,
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.tone).toBe("error");
        expect(result.title).toBe(
          status === 401 ? "Authentication required" : "Access denied",
        );
      }
      expect(isHelperLiveCooldownActive(Date.now(), cooldownState)).toBe(false);
    },
  );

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
      request: makeRequest("Explain this page"),
      isOnline: () => true,
      now: () => 1_000,
      cooldownState,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(cached.ok && cached.responseSource).toBe(
      HELPER_RESPONSE_SOURCE.INTERNAL,
    );

    const retried = await sendHelperChatMessage({
      request: makeRequest("Explain this page"),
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
      expect(retried.data.message).toBe("Live Gemini answer.");
    }
    expect(isHelperLiveCooldownActive(2_000, cooldownState)).toBe(false);
  });
});
