import { describe, expect, it } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
  SETTLEMENT_STATUS,
} from "@/types";
import {
  advanceGuidedFlow,
  detectGuidedFlowIntent,
  startGuidedFlow,
} from "@/components/shell/utils/ai-helper-guided-flow";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const EXPENSE_ID_1 = "22222222-2222-4222-8222-222222222222";
const SETTLEMENT_ID_1 = "44444444-4444-4444-8444-444444444444";

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID,
    activeGroupName: "Apt 4B Roommates",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    groups: [{ id: GROUP_ID, name: "Apt 4B Roommates", status: "ACTIVE" }],
    expenses: [
      {
        id: EXPENSE_ID_1,
        description: "Costco Run",
        amountCents: 12000,
      },
    ],
    settlements: [
      {
        id: SETTLEMENT_ID_1,
        groupId: GROUP_ID,
        amountCents: 4500,
        status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
      },
    ],
    settlementHandles: [],
    ...overrides,
  };
}

function assertCleanPrompt(message: string, fieldLabel?: string): void {
  expect(message).not.toContain("•");
  expect(message).not.toContain("·");
  expect(message).not.toContain("*");
  if (fieldLabel !== undefined) {
    expect(fieldLabel).not.toContain("*");
    expect(fieldLabel).not.toContain("•");
    expect(fieldLabel).not.toContain("·");
  }
}

describe("detectGuidedFlowIntent", () => {
  it.each([
    { pageId: "expenses", prompt: "Add a shared expense", expected: "CREATE_EXPENSE" },
    { pageId: "expenses", prompt: "Add an expense", expected: "CREATE_EXPENSE" },
    { pageId: "expenses", prompt: "Add an expense adjustment", expected: "CREATE_EXPENSE_ADJUSTMENT" },
    { pageId: "split-groups", prompt: "Create a new group", expected: "CREATE_GROUP" },
    { pageId: "split-groups", prompt: "Create a split group", expected: "CREATE_GROUP" },
    { pageId: "settings", prompt: "Add a settlement handle", expected: "ADD_SETTLEMENT_HANDLE" },
    { pageId: "settings", prompt: "Update user settings", expected: "UPDATE_USER_SETTINGS" },
    { pageId: "settings", prompt: "Update notification settings", expected: "UPDATE_USER_SETTINGS" },
    { pageId: "dashboard", prompt: "Confirm settlement", expected: "CONFIRM_SETTLEMENT" },
  ])("detects $expected for '$prompt' on $pageId", ({ pageId, prompt, expected }) => {
    expect(detectGuidedFlowIntent(prompt, pageId)).toBe(expected);
  });

  it("returns null for wrong page or unrecognized text", () => {
    expect(detectGuidedFlowIntent("Add a shared expense", "dashboard")).toBeNull();
    expect(detectGuidedFlowIntent("Create a new group", "expenses")).toBeNull();
    expect(detectGuidedFlowIntent("hello world", "expenses")).toBeNull();
    expect(detectGuidedFlowIntent("   ", "expenses")).toBeNull();
  });
});

describe("guided flow happy paths and inputKinds", () => {
  it("completes CREATE_EXPENSE 4-step flow (text -> amount -> select -> date) and emits ACTION_PROPOSAL", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
    expect(s0.nextSession?.stepIndex).toBe(0);
    expect(s0.promptMeta?.inputKind).toBe("text");
    expect(s0.promptMeta?.fieldLabel).toBe("Merchant or description");
    assertCleanPrompt(s0.reply.message, s0.promptMeta?.fieldLabel);

    const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);
    expect(s1.nextSession?.stepIndex).toBe(1);
    expect(s1.promptMeta?.inputKind).toBe("amount");
    expect(s1.promptMeta?.fieldLabel).toBe("Amount");
    assertCleanPrompt(s1.reply.message, s1.promptMeta?.fieldLabel);

    const s2 = advanceGuidedFlow(s1.nextSession!, "45.50", snapshot);
    expect(s2.nextSession?.stepIndex).toBe(2);
    expect(s2.promptMeta?.inputKind).toBe("select");
    expect(s2.promptMeta?.fieldLabel).toBe("Category");
    assertCleanPrompt(s2.reply.message, s2.promptMeta?.fieldLabel);

    const s3 = advanceGuidedFlow(s2.nextSession!, "Dining & Social", snapshot);
    expect(s3.nextSession?.stepIndex).toBe(3);
    expect(s3.promptMeta?.inputKind).toBe("date");
    expect(s3.promptMeta?.fieldLabel).toBe("Expense date");
    assertCleanPrompt(s3.reply.message, s3.promptMeta?.fieldLabel);

    const done = advanceGuidedFlow(s3.nextSession!, "2026-12-18", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.promptMeta).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.CREATE_EXPENSE);
    expect(JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}")).toMatchObject({
      groupId: GROUP_ID,
      description: "Sushi Bar",
      category: "Dining & Social",
      amountCents: 4550,
      expenseDate: "2026-12-18",
    });
  });

  it("completes CREATE_EXPENSE_ADJUSTMENT 3-step flow (select -> amount -> text)", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE_ADJUSTMENT", snapshot);
    expect(s0.nextSession?.stepIndex).toBe(0);
    expect(s0.promptMeta?.inputKind).toBe("select");
    expect(s0.promptMeta?.options).toHaveLength(1);
    assertCleanPrompt(s0.reply.message, s0.promptMeta?.fieldLabel);

    const s1 = advanceGuidedFlow(s0.nextSession!, "1", snapshot);
    expect(s1.nextSession?.stepIndex).toBe(1);
    expect(s1.promptMeta?.inputKind).toBe("amount");
    expect(s1.promptMeta?.fieldLabel).toBe("Adjustment amount");
    assertCleanPrompt(s1.reply.message, s1.promptMeta?.fieldLabel);

    const s2 = advanceGuidedFlow(s1.nextSession!, "-10.25", snapshot);
    expect(s2.nextSession?.stepIndex).toBe(2);
    expect(s2.promptMeta?.inputKind).toBe("text");
    expect(s2.promptMeta?.fieldLabel).toBe("Reason");
    assertCleanPrompt(s2.reply.message, s2.promptMeta?.fieldLabel);

    const done = advanceGuidedFlow(s2.nextSession!, "Returned damaged item", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
    );
    expect(done.reply.actionProposal?.targetEndpoint).toBe(`/api/expenses/${EXPENSE_ID_1}/adjustments`);
    expect(JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}")).toMatchObject({
      groupId: GROUP_ID,
      deltaCents: -1025,
      reason: "Returned damaged item",
    });
  });

  it("completes CREATE_GROUP 5-step flow (text -> select -> select -> segmented -> number)", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      pathname: "/split-groups",
    });
    const s0 = startGuidedFlow("CREATE_GROUP", snapshot);
    expect(s0.promptMeta?.inputKind).toBe("text");
    assertCleanPrompt(s0.reply.message, s0.promptMeta?.fieldLabel);

    const s1 = advanceGuidedFlow(s0.nextSession!, "Bali Trip", snapshot);
    expect(s1.promptMeta?.inputKind).toBe("select");
    assertCleanPrompt(s1.reply.message, s1.promptMeta?.fieldLabel);

    const s2 = advanceGuidedFlow(s1.nextSession!, "usd", snapshot);
    expect(s2.promptMeta?.inputKind).toBe("select");
    assertCleanPrompt(s2.reply.message, s2.promptMeta?.fieldLabel);

    const s3 = advanceGuidedFlow(s2.nextSession!, "Trip", snapshot);
    expect(s3.promptMeta?.inputKind).toBe("segmented");
    assertCleanPrompt(s3.reply.message, s3.promptMeta?.fieldLabel);

    const s4 = advanceGuidedFlow(s3.nextSession!, "Equal", snapshot);
    expect(s4.promptMeta?.inputKind).toBe("number");
    assertCleanPrompt(s4.reply.message, s4.promptMeta?.fieldLabel);

    const done = advanceGuidedFlow(s4.nextSession!, "15", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(HELPER_ACTION_TYPE.CREATE_GROUP);
    expect(JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}")).toMatchObject({
      name: "Bali Trip",
      baseCurrency: "USD",
      category: "TRIP",
      splitMode: "EQUAL",
      billingCycleAnchorDay: 15,
    });
  });

  it("completes ADD_SETTLEMENT_HANDLE 2-step flow (select -> text)", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SETTINGS,
      pathname: "/settings",
    });
    const s0 = startGuidedFlow("ADD_SETTLEMENT_HANDLE", snapshot);
    expect(s0.promptMeta?.inputKind).toBe("select");
    assertCleanPrompt(s0.reply.message, s0.promptMeta?.fieldLabel);

    const s1 = advanceGuidedFlow(s0.nextSession!, "Venmo", snapshot);
    expect(s1.promptMeta?.inputKind).toBe("text");
    assertCleanPrompt(s1.reply.message, s1.promptMeta?.fieldLabel);

    const done = advanceGuidedFlow(s1.nextSession!, "@alex-smith", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.ADD_SETTLEMENT_HANDLE,
    );
    expect(JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}")).toMatchObject({
      provider: "VENMO",
      handle: "@alex-smith",
    });
  });

  it("completes UPDATE_USER_SETTINGS 2-step flow (select -> switch)", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SETTINGS,
      pathname: "/settings",
    });
    const s0 = startGuidedFlow("UPDATE_USER_SETTINGS", snapshot);
    expect(s0.promptMeta?.inputKind).toBe("select");
    assertCleanPrompt(s0.reply.message, s0.promptMeta?.fieldLabel);

    const s1 = advanceGuidedFlow(s0.nextSession!, "SMS nudges", snapshot);
    expect(s1.promptMeta?.inputKind).toBe("switch");
    assertCleanPrompt(s1.reply.message, s1.promptMeta?.fieldLabel);

    const done = advanceGuidedFlow(s1.nextSession!, "true", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
    );
    expect(JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}")).toEqual({
      notificationPrefs: { smsNudgesOptIn: true },
    });
  });

  it("completes CONFIRM_SETTLEMENT 1-step flow (select)", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.DASHBOARD,
      pathname: "/dashboard",
    });
    const s0 = startGuidedFlow("CONFIRM_SETTLEMENT", snapshot);
    expect(s0.promptMeta?.inputKind).toBe("select");
    assertCleanPrompt(s0.reply.message, s0.promptMeta?.fieldLabel);

    const done = advanceGuidedFlow(s0.nextSession!, "1", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.CONFIRM_SETTLEMENT,
    );
    expect(done.reply.actionProposal?.targetEndpoint).toBe(
      `/api/settlements/${SETTLEMENT_ID_1}/confirm`,
    );
  });
});

describe("strict validation, re-ask loops, cancellation, and missing prerequisites", () => {
  it("re-asks on short/empty description and keeps stepIndex and promptMeta", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);

    for (const bad of ["", "   ", "a"]) {
      const retry = advanceGuidedFlow(s0.nextSession!, bad, snapshot);
      expect(retry.nextSession?.stepIndex).toBe(0);
      expect(retry.promptMeta?.fieldLabel).toBe("Merchant or description");
      assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
    }
  });

  it.each(["abc", "-5", "0"])(
    "re-asks on invalid CREATE_EXPENSE amount: %s",
    (badAmount) => {
      const snapshot = makeSnapshot();
      const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
      const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);

      const retry = advanceGuidedFlow(s1.nextSession!, badAmount, snapshot);
      expect(retry.nextSession?.stepIndex).toBe(1);
      expect(retry.promptMeta?.fieldLabel).toBe("Amount");
      assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
    },
  );

  it("re-asks on invalid category and keeps promptMeta options", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
    const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);
    const s2 = advanceGuidedFlow(s1.nextSession!, "45.50", snapshot);

    const retry = advanceGuidedFlow(s2.nextSession!, "NotACategory", snapshot);
    expect(retry.nextSession?.stepIndex).toBe(2);
    expect(retry.promptMeta?.inputKind).toBe("select");
    expect(retry.promptMeta?.options?.length).toBeGreaterThan(0);
    assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
  });

  it("re-asks on invalid date in CREATE_EXPENSE step 4", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
    const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);
    const s2 = advanceGuidedFlow(s1.nextSession!, "45.50", snapshot);
    const s3 = advanceGuidedFlow(s2.nextSession!, "Dining & Social", snapshot);

    const retry = advanceGuidedFlow(s3.nextSession!, "2026-02-31", snapshot);
    expect(retry.nextSession?.stepIndex).toBe(3);
    expect(retry.promptMeta?.inputKind).toBe("date");
    assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
  });

  it.each(["0", "29", "abc"])(
    "re-asks on invalid billingCycleAnchorDay: %s",
    (badDay) => {
      const snapshot = makeSnapshot({
        pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
        pathname: "/split-groups",
      });
      const s0 = startGuidedFlow("CREATE_GROUP", snapshot);
      const s1 = advanceGuidedFlow(s0.nextSession!, "Bali Trip", snapshot);
      const s2 = advanceGuidedFlow(s1.nextSession!, "USD", snapshot);
      const s3 = advanceGuidedFlow(s2.nextSession!, "Trip", snapshot);
      const s4 = advanceGuidedFlow(s3.nextSession!, "Equal", snapshot);

      const retry = advanceGuidedFlow(s4.nextSession!, badDay, snapshot);
      expect(retry.nextSession?.stepIndex).toBe(4);
      expect(retry.promptMeta?.fieldLabel).toBe("Billing cycle day");
      assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
    },
  );

  it.each(["cancel", "stop", "exit"])(
    "terminates guided flow cleanly on '%s'",
    (keyword) => {
      const snapshot = makeSnapshot();
      const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
      const cancelled = advanceGuidedFlow(s0.nextSession!, keyword, snapshot);

      expect(cancelled.nextSession).toBeNull();
      expect(cancelled.promptMeta).toBeNull();
      expect(cancelled.reply.kind).toBe(HELPER_RESPONSE_KIND.EXPLANATION);
      expect(cancelled.reply.message).toContain("Cancelled");
    },
  );

  it("aborts cleanly when prerequisites are missing", () => {
    const noGroup = startGuidedFlow(
      "CREATE_EXPENSE",
      makeSnapshot({ activeGroupId: null, activeGroupName: null }),
    );
    expect(noGroup.nextSession).toBeNull();
    expect(noGroup.promptMeta).toBeNull();
    expect(noGroup.reply.message).toContain("Select a specific split group first");

    const noExpenses = startGuidedFlow(
      "CREATE_EXPENSE_ADJUSTMENT",
      makeSnapshot({ expenses: [] }),
    );
    expect(noExpenses.nextSession).toBeNull();
    expect(noExpenses.promptMeta).toBeNull();
    expect(noExpenses.reply.message).toContain("no expenses loaded");

    const noPending = startGuidedFlow(
      "CONFIRM_SETTLEMENT",
      makeSnapshot({
        pageId: HELPER_PAGE_ID.DASHBOARD,
        pathname: "/dashboard",
        settlements: [],
      }),
    );
    expect(noPending.nextSession).toBeNull();
    expect(noPending.promptMeta).toBeNull();
    expect(noPending.reply.message).toContain("no pending settlements");

    const lockedExpense = startGuidedFlow(
      "CREATE_EXPENSE",
      makeSnapshot({ isCycleLocked: true }),
    );
    expect(lockedExpense.nextSession).toBeNull();
    expect(lockedExpense.reply.message).toContain("locked");
  });
});
