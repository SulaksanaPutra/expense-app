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

describe("generateInternalHelperReply", () => {
  describe("operational page explanations", () => {
    it.each([
      { pageId: HELPER_PAGE_ID.DASHBOARD, pathname: "/dashboard", label: "Dashboard" },
      { pageId: HELPER_PAGE_ID.EXPENSES, pathname: "/expenses", label: "Expenses" },
      { pageId: HELPER_PAGE_ID.SPLIT_GROUPS, pathname: "/split-groups", label: "Split Groups" },
      { pageId: HELPER_PAGE_ID.SETTINGS, pathname: "/settings", label: "Settings" },
    ])(
      "explains $pageId in crisp plain language with zero bullets or jargon",
      ({ pageId, pathname, label }) => {
        const reply = generateInternalHelperReply(
          makeRequest("Explain this page", { pageId, pathname }),
        );

        expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
        expect(reply.message).toContain(label);
        expect(reply.message).toContain("Apt 4B Roommates");
        expect(reply.message).toContain("December 2026");
        expect(reply.message).toContain("+$42.50");
        assertPlainLanguage(reply.message);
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
      expect(reply.message).toContain("all of your groups");
      assertPlainLanguage(reply.message);
    });

    it("returns plain-language fallback for unknown top-level prompts", () => {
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
    ])("declines danger-zone request: %s", (prompt) => {
      const reply = generateInternalHelperReply(makeRequest(prompt));
      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toContain("cannot be run here");
      expect(reply.actionProposal).toBeNull();
      assertPlainLanguage(reply.message);
    });

    it("redirects report/export requests to /reports preserving group and cycle", () => {
      const reply = generateInternalHelperReply(
        makeRequest("export csv report for this month"),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.REDIRECT_PROPOSAL);
      expect(reply.redirectProposal?.targetPageId).toBe(HELPER_PAGE_ID.REPORTS);
      expect(reply.redirectProposal?.targetPath).toBe(
        `/reports?group=${GROUP_ID}&cycle=2026-12`,
      );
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
      expect(reply.message).toContain("requires a group Admin");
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
      expect(reply.message).toContain("archived and read-only");
      expect(reply.actionProposal).toBeNull();
    });

    it("declines direct expense edit on a locked cycle", () => {
      const reply = generateInternalHelperReply(
        makeRequest("edit the groceries expense", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
          isCycleLocked: true,
        }),
      );

      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message).toContain("locked");
      expect(reply.message).toContain("adjustment");
      assertPlainLanguage(reply.message);
    });
  });

  describe("delegation to guided and edit-row flows", () => {
    it("starts CREATE_EXPENSE guided flow and uses clean fieldLabel", () => {
      const turn = generateInternalHelperTurn(
        makeRequest("Add a shared expense", {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );

      expect(turn.nextSession?.action).toBe("CREATE_EXPENSE");
      expect(turn.promptMeta?.inputKind).toBe("text");
      expect(turn.promptMeta?.fieldLabel).toBe("Merchant or description");
      assertPlainLanguage(turn.reply.message);
    });

    it("delegates Edit an expense to EDIT_EXPENSE edit-row flow and advances search step", () => {
      const snapshotOverrides: Partial<HelperPageSnapshotRequest> = {
        pageId: HELPER_PAGE_ID.EXPENSES,
        pathname: "/expenses",
      };
      const s0 = generateInternalHelperTurn(
        makeRequest("Edit an expense", snapshotOverrides),
      );

      expect(s0.nextSession?.action).toBe("EDIT_EXPENSE");
      expect(s0.promptMeta?.inputKind).toBe("text");
      assertPlainLanguage(s0.reply.message);

      const s1 = generateInternalHelperTurn(
        makeRequest("groceries", snapshotOverrides),
        s0.nextSession,
      );
      expect(s1.nextSession?.action).toBe("EDIT_EXPENSE");
      expect(s1.nextSession?.stepIndex).toBe(1);
      expect(s1.promptMeta?.inputKind).toBe("select");
      expect(s1.promptMeta?.options).toHaveLength(1);
    });

    it("delegates Edit a group to EDIT_GROUP edit-row flow", () => {
      const turn = generateInternalHelperTurn(
        makeRequest("Edit a group", {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
        }),
      );

      expect(turn.nextSession?.action).toBe("EDIT_GROUP");
      expect(turn.promptMeta?.inputKind).toBe("text");
      assertPlainLanguage(turn.reply.message);
    });

    it("proposes CREATE_EXPENSE, CREATE_GROUP, ADD_SETTLEMENT_HANDLE, UPDATE_USER_SETTINGS, and CONFIRM_SETTLEMENT", () => {
      const expense = generateInternalHelperReply(
        makeRequest('Add expense "Team dinner" $45', {
          pageId: HELPER_PAGE_ID.EXPENSES,
          pathname: "/expenses",
        }),
      );
      expect(expense.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(expense.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.CREATE_EXPENSE);

      const group = generateInternalHelperReply(
        makeRequest('Create group "Bali Trip" USD anchor 1 equal trip', {
          pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
          pathname: "/split-groups",
        }),
      );
      expect(group.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(group.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.CREATE_GROUP);

      const handle = generateInternalHelperReply(
        makeRequest("Add Venmo handle @alex-smith default", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
      );
      expect(handle.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(handle.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE);

      const settings = generateInternalHelperReply(
        makeRequest("Enable SMS nudges and set default split method to PERCENTAGE", {
          pageId: HELPER_PAGE_ID.SETTINGS,
          pathname: "/settings",
        }),
      );
      expect(settings.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(settings.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS);

      const settlement = generateInternalHelperReply(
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
      expect(settlement.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(settlement.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT);
    });
  });

  describe("domain Q&A templates", () => {
    it.each([
      { prompt: "What split modes are supported?", expectedSnippet: "Equal splits" },
      { prompt: "How do locked cycles work?", expectedSnippet: "frozen" },
      { prompt: "Explain debt simplification", expectedSnippet: "smallest set" },
      { prompt: "Why is my settlement pending confirmation?", expectedSnippet: "pending" },
      { prompt: "What is the anchor day?", expectedSnippet: "1 to 28" },
      { prompt: "What can the offline internal helper do?", expectedSnippet: "offline" },
    ])("answers domain question cleanly: $prompt", ({ prompt, expectedSnippet }) => {
      const reply = generateInternalHelperReply(makeRequest(prompt));
      expect(reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(reply.message.toLowerCase()).toContain(expectedSnippet.toLowerCase());
      assertPlainLanguage(reply.message);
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
    expect(cached.ok && cached.responseSource).toBe(HELPER_RESPONSE_SOURCE.INTERNAL);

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
    }
    expect(isHelperLiveCooldownActive(2_000, cooldownState)).toBe(false);
  });
});
