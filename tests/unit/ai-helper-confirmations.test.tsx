import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HELPER_FALLBACK_REASON,
  HELPER_RESPONSE_SOURCE,
  isHelperLiveCooldownActive,
  resetHelperLiveCooldown,
  sendHelperChatMessage,
  type HelperCooldownState,
} from "@/components/shell/utils/ai-helper-client";
import { generateInternalHelperTurn } from "@/components/shell/utils/ai-helper-internal";
import type {
  HelperChatResource,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
import {
  HELPER_INTERNAL_TURN_STATUS,
  type ActionPreviewStatus,
  type AssistantChatEntry,
  type GuidedFlowSession,
} from "@/utils/ai-helper-ui-types";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const SECOND_GROUP_ID = "22222222-2222-4222-8222-222222222222";
const EXPENSE_DINNER_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_UBER_ID = "44444444-4444-4444-8444-444444444444";
const BASE_NOW = 1_766_392_202_000;

type ConfirmationCategory =
  | "EXPLICIT_PROPOSAL"
  | "CANCEL_BEFORE_CONFIRM"
  | "SUPERSEDED_PROPOSAL"
  | "EDIT_THEN_CONFIRM"
  | "VALIDATION_GUARD"
  | "FORBIDDEN_GROUP_ERROR"
  | "OFFLINE_SAFETY";

type SnapshotKey =
  | "expensesDefault"
  | "expensesPopulated"
  | "expensesLocked"
  | "expensesArchived"
  | "dashboardDefault"
  | "splitGroupsDefault"
  | "splitGroupsMember"
  | "settingsDefault";

interface ConfirmationCase {
  id: string;
  category: ConfirmationCategory;
  input: string;
  snapshot: SnapshotKey;
  session?: GuidedFlowSession | null;
  expectedKind?: HelperChatResource["kind"];
  expectedActionType?: string;
  expectedRedirectPageId?: HelperPageSnapshotRequest["pageId"];
  expectedSessionAction?: string;
  expectedAmountCents?: number;
  expectedMessageSubstring?: string;
  expectedErrorTitle?: string;
  expectedErrorDescription?: string;
  cooldownActive?: boolean;
  emptyServerError?: boolean;
}

const POPULATED_EXPENSES: HelperPageSnapshotRequest["expenses"] = [
  {
    id: EXPENSE_DINNER_ID,
    groupId: GROUP_ID,
    description: "Team Dinner",
    amountCents: 12050,
  },
  {
    id: EXPENSE_UBER_ID,
    groupId: GROUP_ID,
    description: "Uber Ride",
    amountCents: 2450,
  },
];

const POPULATED_GROUPS: HelperPageSnapshotRequest["groups"] = [
  { id: GROUP_ID, name: "Household", status: "ACTIVE" },
  { id: SECOND_GROUP_ID, name: "Bali Trip", status: "ACTIVE" },
];

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest>,
): HelperPageSnapshotRequest {
  const pageId = overrides.pageId ?? "expenses";
  return {
    pageId,
    pathname: overrides.pathname ?? `/${pageId}`,
    activeGroupId: GROUP_ID,
    activeGroupName: "Household",
    activeGroupStatus: "ACTIVE",
    currentUserRole: "ADMIN",
    currency: "USD",
    cycleSlug: "2026-12",
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    expenses: [],
    groups: POPULATED_GROUPS,
    settlements: [],
    settlementHandles: [],
    ...overrides,
  };
}

const SNAPSHOTS: Record<SnapshotKey, HelperPageSnapshotRequest> = {
  expensesDefault: makeSnapshot({ pageId: "expenses" }),
  expensesPopulated: makeSnapshot({
    pageId: "expenses",
    expenses: POPULATED_EXPENSES,
  }),
  expensesLocked: makeSnapshot({
    pageId: "expenses",
    isCycleLocked: true,
    expenses: POPULATED_EXPENSES,
  }),
  expensesArchived: makeSnapshot({
    pageId: "expenses",
    activeGroupStatus: "ARCHIVED",
    expenses: POPULATED_EXPENSES,
  }),
  dashboardDefault: makeSnapshot({ pageId: "dashboard" }),
  splitGroupsDefault: makeSnapshot({ pageId: "split-groups" }),
  splitGroupsMember: makeSnapshot({
    pageId: "split-groups",
    currentUserRole: "MEMBER",
  }),
  settingsDefault: makeSnapshot({ pageId: "settings" }),
};

const EDIT_EXPENSE_STEP0_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 0,
  values: {},
};

const EDIT_EXPENSE_STEP2_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 2,
  values: {
    expenseId: EXPENSE_DINNER_ID,
    expenseLabel: "Team Dinner ($120.50)",
  },
};

const EDIT_EXPENSE_AMOUNT_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 3,
  values: {
    expenseId: EXPENSE_DINNER_ID,
    expenseLabel: "Team Dinner ($120.50)",
    field: "amountCents",
    fieldLabel: "Amount",
  },
};

const EDIT_EXPENSE_DESC_SESSION: GuidedFlowSession = {
  action: "EDIT_EXPENSE",
  pageId: "expenses",
  stepIndex: 3,
  values: {
    expenseId: EXPENSE_UBER_ID,
    expenseLabel: "Uber Ride ($24.50)",
    field: "description",
    fieldLabel: "Merchant / Description",
  },
};

function supersedePriorReadyProposal(
  entries: AssistantChatEntry[],
  nextResource: HelperChatResource,
  nextId: string,
): AssistantChatEntry[] {
  const updated = entries.map((entry) =>
    entry.proposalStatus === "READY"
      ? { ...entry, proposalStatus: "CANCELLED" as ActionPreviewStatus }
      : entry,
  );
  return [
    ...updated,
    {
      id: nextId,
      role: "assistant",
      resource: nextResource,
      responseSource: HELPER_RESPONSE_SOURCE.INTERNAL,
      proposalStatus:
        nextResource.kind === "ACTION_PROPOSAL" ? "READY" : undefined,
      proposalError: null,
    },
  ];
}

function parsePayload(
  payloadJson: string | undefined,
): Record<string, unknown> {
  return JSON.parse(payloadJson ?? "{}") as Record<string, unknown>;
}

const CONFIRMATION_CASES: ConfirmationCase[] = [
  // Explicit confirmation proposals (6)
  {
    id: "CONF-H01",
    category: "EXPLICIT_PROPOSAL",
    input: "log artisan coffee 7.25",
    snapshot: "expensesDefault",
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "CREATE_EXPENSE",
    expectedAmountCents: 725,
  },
  {
    id: "CONF-H02",
    category: "EXPLICIT_PROPOSAL",
    input: "148.90",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_AMOUNT_SESSION,
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "UPDATE_EXPENSE",
    expectedAmountCents: 14890,
  },
  {
    id: "CONF-H03",
    category: "EXPLICIT_PROPOSAL",
    input: "create an adjustment for locked december bill",
    snapshot: "expensesLocked",
    expectedSessionAction: "CREATE_EXPENSE_ADJUSTMENT",
  },
  {
    id: "CONF-H04",
    category: "EXPLICIT_PROPOSAL",
    input: 'create group "Kyoto Autumn" JPY anchor day 10 equal',
    snapshot: "splitGroupsDefault",
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "CREATE_GROUP",
  },
  {
    id: "CONF-H05",
    category: "EXPLICIT_PROPOSAL",
    input: "set default split method to exact for my profile",
    snapshot: "settingsDefault",
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "UPDATE_USER_SETTINGS",
  },
  {
    id: "CONF-H06",
    category: "EXPLICIT_PROPOSAL",
    input: "create a new split group for roommates",
    snapshot: "dashboardDefault",
    expectedKind: "REDIRECT_PROPOSAL",
    expectedRedirectPageId: "split-groups",
  },

  // Cancel-before-confirm (4)
  {
    id: "CONF-H07",
    category: "CANCEL_BEFORE_CONFIRM",
    input: "cancel",
    snapshot: "expensesPopulated",
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "Cancelled",
  },
  {
    id: "CONF-H08",
    category: "CANCEL_BEFORE_CONFIRM",
    input: "never mind",
    snapshot: "expensesPopulated",
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "Cancelled",
  },
  {
    id: "CONF-H09",
    category: "CANCEL_BEFORE_CONFIRM",
    input: "abort",
    snapshot: "expensesPopulated",
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "Cancelled",
  },
  {
    id: "CONF-H10",
    category: "CANCEL_BEFORE_CONFIRM",
    input: "forget it",
    snapshot: "expensesPopulated",
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "Cancelled",
  },

  // Superseded proposal behavior (2)
  {
    id: "CONF-H11",
    category: "SUPERSEDED_PROPOSAL",
    input: "log subway pass 33.00",
    snapshot: "expensesDefault",
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "CREATE_EXPENSE",
    expectedAmountCents: 3300,
  },
  {
    id: "CONF-H12",
    category: "SUPERSEDED_PROPOSAL",
    input: "add venmo handle @confirm-user default",
    snapshot: "settingsDefault",
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "ADD_SETTLEMENT_HANDLE",
  },

  // Edit-then-confirm wizard (3)
  {
    id: "CONF-H13",
    category: "EDIT_THEN_CONFIRM",
    input: "Team Dinner",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP0_SESSION,
    expectedSessionAction: "EDIT_EXPENSE",
    expectedMessageSubstring: "Choose the expense",
  },
  {
    id: "CONF-H14",
    category: "EDIT_THEN_CONFIRM",
    input: "Amount",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_STEP2_SESSION,
    expectedSessionAction: "EDIT_EXPENSE",
    expectedMessageSubstring: "new value",
  },
  {
    id: "CONF-H15",
    category: "EDIT_THEN_CONFIRM",
    input: "Uber Airport Pickup",
    snapshot: "expensesPopulated",
    session: EDIT_EXPENSE_DESC_SESSION,
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "UPDATE_EXPENSE",
  },

  // Confirmation validation guards (5)
  {
    id: "CONF-H16",
    category: "VALIDATION_GUARD",
    input: 'add expense -42 "Negative Charge"',
    snapshot: "expensesDefault",
  },
  {
    id: "CONF-H17",
    category: "VALIDATION_GUARD",
    input: 'add expense $0.00 "Zero Charge"',
    snapshot: "expensesDefault",
  },
  {
    id: "CONF-H18",
    category: "VALIDATION_GUARD",
    input: "log locked lunch 19.50",
    snapshot: "expensesLocked",
  },
  {
    id: "CONF-H19",
    category: "VALIDATION_GUARD",
    input: "edit the archived household expense",
    snapshot: "expensesArchived",
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "archived",
  },
  {
    id: "CONF-H20",
    category: "VALIDATION_GUARD",
    input: "rename the household group as member",
    snapshot: "splitGroupsMember",
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "Admin",
  },

  // GROUP_MEMBER_REQUIRED HTTP 403 error formatting (2)
  {
    id: "CONF-H21",
    category: "FORBIDDEN_GROUP_ERROR",
    input: "confirm membership check hello",
    snapshot: "expensesDefault",
    expectedErrorTitle: "Group access expired",
    expectedErrorDescription: "Group membership required.",
    emptyServerError: false,
  },
  {
    id: "CONF-H22",
    category: "FORBIDDEN_GROUP_ERROR",
    input: "confirm stale group fallback check",
    snapshot: "expensesDefault",
    expectedErrorTitle: "Group access expired",
    expectedErrorDescription:
      "You are no longer a member of the selected group. Switch to another active group or refresh the page to continue.",
    emptyServerError: true,
  },

  // Offline confirmation safety (3)
  {
    id: "CONF-H23",
    category: "OFFLINE_SAFETY",
    input: "log train ticket 21.50",
    snapshot: "expensesDefault",
    cooldownActive: false,
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "CREATE_EXPENSE",
    expectedAmountCents: 2150,
  },
  {
    id: "CONF-H24",
    category: "OFFLINE_SAFETY",
    input: "log airport taxi 54.00",
    snapshot: "expensesDefault",
    cooldownActive: true,
    expectedKind: "ACTION_PROPOSAL",
    expectedActionType: "CREATE_EXPENSE",
    expectedAmountCents: 5400,
  },
  {
    id: "CONF-H25",
    category: "OFFLINE_SAFETY",
    input: "stop",
    snapshot: "expensesDefault",
    cooldownActive: true,
    expectedKind: "EXPLANATION",
    expectedMessageSubstring: "Cancelled",
  },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ai-helper-v2 confirmation flows (25 unique cases)", () => {
  it("contains exactly 25 strictly unique confirmation-flow inputs", () => {
    expect(CONFIRMATION_CASES).toHaveLength(25);
    expect(
      new Set(CONFIRMATION_CASES.map((c) => c.input.trim().toLowerCase())).size,
    ).toBe(25);
  });

  const explicitProposalCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "EXPLICIT_PROPOSAL",
  );
  const cancelCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "CANCEL_BEFORE_CONFIRM",
  );
  const supersededCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "SUPERSEDED_PROPOSAL",
  );
  const editCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "EDIT_THEN_CONFIRM",
  );
  const guardCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "VALIDATION_GUARD",
  );
  const forbiddenCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "FORBIDDEN_GROUP_ERROR",
  );
  const offlineCases = CONFIRMATION_CASES.filter(
    (c) => c.category === "OFFLINE_SAFETY",
  );

  it.each(explicitProposalCases)("$id explicit proposal: $input", (c) => {
    const outcome = generateInternalHelperTurn(
      { message: c.input, pageSnapshot: SNAPSHOTS[c.snapshot], history: [] },
      c.session ?? null,
    );
    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.reply.kind).toBe(c.expectedKind ?? "EXPLANATION");
    expect(outcome.result.reply.actionProposal?.actionType).toBe(
      c.expectedActionType,
    );
    expect(outcome.result.reply.redirectProposal?.targetPageId).toBe(
      c.expectedRedirectPageId,
    );
    expect(outcome.result.nextSession?.action).toBe(c.expectedSessionAction);
    const payload = parsePayload(outcome.result.reply.actionProposal?.payloadJson);
    expect(
      c.expectedAmountCents !== undefined ? payload.amountCents : undefined,
    ).toBe(c.expectedAmountCents);
  });

  it.each(cancelCases)("$id cancel-before-confirm: $input", async (c) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const res = await sendHelperChatMessage({
      request: {
        message: c.input,
        pageSnapshot: SNAPSHOTS[c.snapshot],
        history: [],
      },
      guidedSession: null,
      preferLiveForRetweak: true,
      isOnline: () => true,
      now: () => BASE_NOW,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.ok).toBe(true);
    expect(res.ok ? res.responseSource : undefined).toBe(
      HELPER_RESPONSE_SOURCE.INTERNAL,
    );
    expect(res.ok ? res.data.kind : undefined).toBe(c.expectedKind);
    expect(res.ok ? res.data.actionProposal : undefined).toBeNull();
    expect(res.ok ? res.data.message : "").toContain(
      c.expectedMessageSubstring ?? "",
    );
  });

  it.each(supersededCases)("$id superseded proposal: $input", (c) => {
    const priorEntry: AssistantChatEntry = {
      id: "prior-ready",
      role: "assistant",
      resource: {
        kind: "ACTION_PROPOSAL",
        message: "Prior proposal waiting for confirmation.",
        capabilities: [],
        followUpChips: [],
        actionProposal: {
          actionType: "UPDATE_USER_SETTINGS",
          title: "Prior Proposal",
          targetMethod: "PATCH",
          targetEndpoint: "/api/user/settings",
          confirmLabel: "Confirm",
          payloadJson: JSON.stringify({ autoIncludeInExpenses: true }),
        },
        actionPreviewFields: [],
        redirectProposal: null,
      },
      responseSource: HELPER_RESPONSE_SOURCE.INTERNAL,
      proposalStatus: "READY",
      proposalError: null,
    };

    const outcome = generateInternalHelperTurn({
      message: c.input,
      pageSnapshot: SNAPSHOTS[c.snapshot],
      history: [],
    });

    const timeline = supersedePriorReadyProposal(
      [priorEntry],
      outcome.result.reply,
      `${c.id}-next`,
    );

    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.reply.kind).toBe(c.expectedKind);
    expect(outcome.result.reply.actionProposal?.actionType).toBe(
      c.expectedActionType,
    );
    expect(timeline[0]?.proposalStatus).toBe("CANCELLED");
    expect(timeline[1]?.proposalStatus).toBe("READY");
    const payload = parsePayload(timeline[1]?.resource.actionProposal?.payloadJson);
    expect(
      c.expectedAmountCents !== undefined ? payload.amountCents : undefined,
    ).toBe(c.expectedAmountCents);
  });

  it.each(editCases)("$id edit-then-confirm: $input", (c) => {
    const outcome = generateInternalHelperTurn(
      { message: c.input, pageSnapshot: SNAPSHOTS[c.snapshot], history: [] },
      c.session ?? null,
    );
    expect(outcome.status).toBe(HELPER_INTERNAL_TURN_STATUS.HANDLED);
    expect(outcome.result.reply.kind).toBe(c.expectedKind ?? "EXPLANATION");
    expect(outcome.result.reply.actionProposal?.actionType).toBe(
      c.expectedActionType,
    );
    expect(outcome.result.nextSession?.action).toBe(c.expectedSessionAction);
    expect(outcome.result.reply.message.toLowerCase()).toContain(
      (c.expectedMessageSubstring ?? "").toLowerCase(),
    );
  });

  it.each(guardCases)("$id validation guard: $input", (c) => {
    const outcome = generateInternalHelperTurn({
      message: c.input,
      pageSnapshot: SNAPSHOTS[c.snapshot],
      history: [],
    });
    expect(outcome.result.reply.actionProposal).toBeNull();
    expect(outcome.result.reply.kind).not.toBe("ACTION_PROPOSAL");
    expect(outcome.result.reply.message.toLowerCase()).toContain(
      (c.expectedMessageSubstring ?? "").toLowerCase(),
    );
  });

  it.each(forbiddenCases)("$id 403 GROUP_MEMBER_REQUIRED: $input", async (c) => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify(
          c.emptyServerError
            ? { code: "GROUP_MEMBER_REQUIRED" }
            : {
                code: "GROUP_MEMBER_REQUIRED",
                error: "Group membership required.",
              },
        ),
        {
          status: 403,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    const res = await sendHelperChatMessage({
      request: {
        message: c.input,
        pageSnapshot: SNAPSHOTS[c.snapshot],
        history: [],
      },
      forceLive: true,
      isOnline: () => true,
      now: () => BASE_NOW,
    });

    expect(res.ok).toBe(false);
    expect(res.ok ? undefined : res.tone).toBe("error");
    expect(res.ok ? undefined : res.title).toBe(c.expectedErrorTitle);
    expect(res.ok ? undefined : res.description).toBe(
      c.expectedErrorDescription,
    );
  });

  it.each(offlineCases)("$id offline safety: $input", async (c) => {
    const cooldownState: HelperCooldownState = c.cooldownActive
      ? {
          untilMs: BASE_NOW + 60_000,
          reason: HELPER_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
          consecutiveFailures: 3,
        }
      : { untilMs: 0, reason: null, consecutiveFailures: 0 };

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          code: "AI_SERVICE_UNAVAILABLE",
          error: "Unavailable",
        }),
        { status: 503, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await sendHelperChatMessage({
      request: {
        message: c.input,
        pageSnapshot: SNAPSHOTS[c.snapshot],
        history: [],
      },
      guidedSession: null,
      preferLiveForRetweak: c.input === "stop",
      cooldownState,
      isOnline: () => true,
      now: () => BASE_NOW,
    });

    expect(isHelperLiveCooldownActive(BASE_NOW, cooldownState)).toBe(
      Boolean(c.cooldownActive),
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.ok).toBe(true);
    expect(res.ok ? res.responseSource : undefined).toBe(
      HELPER_RESPONSE_SOURCE.INTERNAL,
    );
    expect(res.ok ? res.data.kind : undefined).toBe(c.expectedKind);
    expect(res.ok ? res.data.actionProposal?.actionType : undefined).toBe(
      c.expectedActionType,
    );
    expect(res.ok ? res.data.message : "").toContain(
      c.expectedMessageSubstring ?? "",
    );
    resetHelperLiveCooldown(cooldownState);
  });
});
