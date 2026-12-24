import { describe, expect, it } from "vitest";
import type {
  HelperActionProposalResource,
  HelperPageSnapshotRequest,
} from "@/dto/ai-helper";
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
  hydrateFlowFromProposal,
  hydrateGuidedFlow,
  startGuidedFlow,
} from "@/components/shell/utils/ai-helper-guided-flow";

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const EXPENSE_ID_1 = "22222222-2222-4222-8222-222222222222";
const SETTLEMENT_ID_1 = "44444444-4444-4444-8444-444444444444";

const EXIT_PROMPT_FRAGMENT =
  'Would you like to exit this guided form? Click Cancel or type "exit" to return to chat.';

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
    {
      pageId: "expenses",
      prompt: "Add a shared expense",
      expected: "CREATE_EXPENSE",
    },
    {
      pageId: "expenses",
      prompt: "Add an expense",
      expected: "CREATE_EXPENSE",
    },
    {
      pageId: "expenses",
      prompt: "Add an expense adjustment",
      expected: "CREATE_EXPENSE_ADJUSTMENT",
    },
    {
      pageId: "split-groups",
      prompt: "Create a new group",
      expected: "CREATE_GROUP",
    },
    {
      pageId: "split-groups",
      prompt: "Create a split group",
      expected: "CREATE_GROUP",
    },
    {
      pageId: "settings",
      prompt: "Add a settlement handle",
      expected: "ADD_SETTLEMENT_HANDLE",
    },
    {
      pageId: "settings",
      prompt: "Update user settings",
      expected: "UPDATE_USER_SETTINGS",
    },
    {
      pageId: "settings",
      prompt: "Update notification settings",
      expected: "UPDATE_USER_SETTINGS",
    },
    {
      pageId: "dashboard",
      prompt: "Confirm settlement",
      expected: "CONFIRM_SETTLEMENT",
    },
  ])(
    "detects $expected for '$prompt' on $pageId",
    ({ pageId, prompt, expected }) => {
      expect(detectGuidedFlowIntent(prompt, pageId)).toBe(expected);
    },
  );

  it("returns null for wrong page or unrecognized text", () => {
    expect(
      detectGuidedFlowIntent("Add a shared expense", "dashboard"),
    ).toBeNull();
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
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.CREATE_EXPENSE,
    );
    expect(
      JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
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

    const done = advanceGuidedFlow(
      s2.nextSession!,
      "Returned damaged item",
      snapshot,
    );
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.ADD_EXPENSE_ADJUSTMENT,
    );
    expect(done.reply.actionProposal?.targetEndpoint).toBe(
      `/api/expenses/${EXPENSE_ID_1}/adjustments`,
    );
    expect(
      JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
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
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.CREATE_GROUP,
    );
    expect(
      JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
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
    expect(
      JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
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
  it("re-asks on short/empty description, keeps stepIndex/promptMeta, and asks whether to exit", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);

    for (const bad of ["", "   ", "a"]) {
      const retry = advanceGuidedFlow(s0.nextSession!, bad, snapshot);
      expect(retry.nextSession?.stepIndex).toBe(0);
      expect(retry.promptMeta?.fieldLabel).toBe("Merchant or description");
      expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
      assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
    }
  });

  it.each(["abc", "-5", "0"])(
    "re-asks on invalid CREATE_EXPENSE amount (%s) with explicit exit prompt",
    (badAmount) => {
      const snapshot = makeSnapshot();
      const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
      const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);

      const retry = advanceGuidedFlow(s1.nextSession!, badAmount, snapshot);
      expect(retry.nextSession?.stepIndex).toBe(1);
      expect(retry.promptMeta?.fieldLabel).toBe("Amount");
      expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
      assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
    },
  );

  it("re-asks on invalid category, keeps promptMeta options, and asks whether to exit", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
    const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);
    const s2 = advanceGuidedFlow(s1.nextSession!, "45.50", snapshot);

    const retry = advanceGuidedFlow(s2.nextSession!, "NotACategory", snapshot);
    expect(retry.nextSession?.stepIndex).toBe(2);
    expect(retry.promptMeta?.inputKind).toBe("select");
    expect(retry.promptMeta?.options?.length).toBeGreaterThan(0);
    expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
    assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
  });

  it("re-asks on invalid date in CREATE_EXPENSE step 4 with explicit exit prompt", () => {
    const snapshot = makeSnapshot();
    const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
    const s1 = advanceGuidedFlow(s0.nextSession!, "Sushi Bar", snapshot);
    const s2 = advanceGuidedFlow(s1.nextSession!, "45.50", snapshot);
    const s3 = advanceGuidedFlow(s2.nextSession!, "Dining & Social", snapshot);

    const retry = advanceGuidedFlow(s3.nextSession!, "2026-02-31", snapshot);
    expect(retry.nextSession?.stepIndex).toBe(3);
    expect(retry.promptMeta?.inputKind).toBe("date");
    expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
    assertCleanPrompt(retry.reply.message, retry.promptMeta?.fieldLabel);
  });

  it.each(["0", "29", "abc"])(
    "re-asks on invalid billingCycleAnchorDay (%s) with explicit exit prompt",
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
      expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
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
      makeSnapshot({ activeGroupId: null, activeGroupName: null, groups: [] }),
    );
    expect(noGroup.nextSession).toBeNull();
    expect(noGroup.promptMeta).toBeNull();
    expect(noGroup.reply.message).toContain(
      "Select a specific split group first",
    );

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

  it.each([
    { currency: "USD", raw: "$1,234.56", expectedCents: 123456 },
    { currency: "EUR", raw: "€42.50", expectedCents: 4250 },
    { currency: "EUR", raw: "€42,50", expectedCents: 4250 },
    { currency: "EUR", raw: "EUR 1.234,56", expectedCents: 123456 },
    { currency: "GBP", raw: "£19.99", expectedCents: 1999 },
    { currency: "SGD", raw: "S$88.40", expectedCents: 8840 },
    { currency: "IDR", raw: "Rp 50.000", expectedCents: 50000 },
    { currency: "IDR", raw: "Rp 50,000", expectedCents: 50000 },
    { currency: "JPY", raw: "¥1,200", expectedCents: 1200 },
  ])(
    "accepts multi-currency CREATE_EXPENSE amount '$raw' ($currency) -> $expectedCents",
    ({ currency, raw, expectedCents }) => {
      const snapshot = makeSnapshot({ currency });
      const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
      const s1 = advanceGuidedFlow(s0.nextSession!, "Local Cafe", snapshot);
      const s2 = advanceGuidedFlow(s1.nextSession!, raw, snapshot);

      expect(s2.nextSession?.stepIndex).toBe(2);
      expect(s2.nextSession?.values.amountCents).toBe(String(expectedCents));
      expect(s2.promptMeta?.fieldLabel).toBe("Category");
    },
  );

  it.each([
    { currency: "EUR", raw: "-€12,50", expectedDelta: -1250 },
    { currency: "GBP", raw: "-£5.25", expectedDelta: -525 },
    { currency: "IDR", raw: "-Rp 10.000", expectedDelta: -10000 },
    { currency: "EUR", raw: "+€7.50", expectedDelta: 750 },
  ])(
    "accepts signed multi-currency CREATE_EXPENSE_ADJUSTMENT amount '$raw' ($currency) -> $expectedDelta",
    ({ currency, raw, expectedDelta }) => {
      const snapshot = makeSnapshot({ currency });
      const s0 = startGuidedFlow("CREATE_EXPENSE_ADJUSTMENT", snapshot);
      const s1 = advanceGuidedFlow(s0.nextSession!, "1", snapshot);
      const s2 = advanceGuidedFlow(s1.nextSession!, raw, snapshot);

      expect(s2.nextSession?.stepIndex).toBe(2);
      expect(s2.nextSession?.values.deltaCents).toBe(String(expectedDelta));
      expect(s2.promptMeta?.fieldLabel).toBe("Reason");
    },
  );

  it.each([
    { currency: "EUR", badAmount: "-€5.00" },
    { currency: "IDR", badAmount: "Rp 50.50" },
    { currency: "USD", badAmount: "12.345" },
  ])(
    "re-asks on invalid multi-currency CREATE_EXPENSE amount '$badAmount' ($currency)",
    ({ currency, badAmount }) => {
      const snapshot = makeSnapshot({ currency });
      const s0 = startGuidedFlow("CREATE_EXPENSE", snapshot);
      const s1 = advanceGuidedFlow(s0.nextSession!, "Local Cafe", snapshot);
      const retry = advanceGuidedFlow(s1.nextSession!, badAmount, snapshot);

      expect(retry.nextSession?.stepIndex).toBe(1);
      expect(retry.promptMeta?.fieldLabel).toBe("Amount");
      expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
    },
  );
});

describe("hydrateGuidedFlow", () => {
  it("pre-fills valid partial CREATE_EXPENSE fields and jumps to the first missing step", () => {
    const snapshot = makeSnapshot();
    const res = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      {
        description: "Trader Joe's",
        amount: "42.50",
      },
      snapshot,
    );

    expect(res.nextSession?.stepIndex).toBe(2);
    expect(res.nextSession?.values).toMatchObject({
      description: "Trader Joe's",
      amountCents: "4250",
    });
    expect(res.promptMeta?.fieldLabel).toBe("Category");
    expect(res.promptMeta?.inputKind).toBe("select");
  });

  it("lands on the first invalid step when a supplied partial field fails validation", () => {
    const snapshot = makeSnapshot();
    const res = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      {
        description: "Coffee Shop",
        amount: "-5.00",
        category: "Dining & Social",
        expenseDate: "2026-12-18",
      },
      snapshot,
    );

    expect(res.nextSession?.stepIndex).toBe(1);
    expect(res.promptMeta?.fieldLabel).toBe("Amount");
    expect(res.nextSession?.values.amountCents).toBeUndefined();
  });

  it("finalizes directly into ACTION_PROPOSAL when all CREATE_EXPENSE fields are valid", () => {
    const snapshot = makeSnapshot();
    const res = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      {
        description: "Ramen Shop",
        amountCents: "2800",
        category: "Dining & Social",
        expenseDate: "2026-12-18",
      },
      snapshot,
    );

    expect(res.nextSession).toBeNull();
    expect(res.promptMeta).toBeNull();
    expect(res.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(res.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.CREATE_EXPENSE,
    );
    expect(
      JSON.parse(res.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
      groupId: GROUP_ID,
      description: "Ramen Shop",
      amountCents: 2800,
      category: "Dining & Social",
      expenseDate: "2026-12-18",
    });
  });

  it("prompts for split group first when hydrating CREATE_EXPENSE from All Groups (activeGroupId=null) and emits a valid ACTION_PROPOSAL", () => {
    const allGroupsSnapshot: HelperPageSnapshotRequest = {
      ...makeSnapshot(),
      activeGroupId: null,
      activeGroupName: null,
      groups: [
        { id: GROUP_ID, name: "Trip to Bali", status: "ACTIVE" },
      ],
    };
    const r0 = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      { category: "Groceries" },
      allGroupsSnapshot,
    );
    expect(r0.nextSession?.stepIndex).toBe(-1);
    expect(r0.promptMeta?.fieldLabel).toBe("Split group");

    const r1 = advanceGuidedFlow(r0.nextSession!, GROUP_ID, allGroupsSnapshot);
    expect(r1.nextSession?.stepIndex).toBe(0);
    const r2 = advanceGuidedFlow(r1.nextSession!, "Jhon wick", allGroupsSnapshot);
    expect(r2.nextSession?.stepIndex).toBe(1);
    const r3 = advanceGuidedFlow(r2.nextSession!, "30", allGroupsSnapshot);
    // Category was already pre-filled ("Groceries"), so it skips step 2 to Date (step 3)
    expect(r3.nextSession?.stepIndex).toBe(3);
    const r4 = advanceGuidedFlow(r3.nextSession!, "2026-12-23", allGroupsSnapshot);

    expect(r4.nextSession).toBeNull();
    expect(r4.reply.kind).toBe("ACTION_PROPOSAL");
    expect(r4.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.CREATE_EXPENSE,
    );
    const payload = JSON.parse(r4.reply.actionProposal?.payloadJson ?? "{}");
    expect(payload.groupId).toBe(GROUP_ID);
    expect(payload.description).toBe("Jhon wick");
    expect(payload.amountCents).toBe(3000);
    expect(payload.category).toBe("Groceries");
    expect(payload.expenseDate).toBe("2026-12-23");
  });

  it("maps merchant/vendor/date aliases and group names in CREATE_EXPENSE hydration and skips already-filled steps", () => {
    const allGroupsSnapshot: HelperPageSnapshotRequest = {
      ...makeSnapshot(),
      activeGroupId: null,
      activeGroupName: null,
      groups: [
        { id: GROUP_ID, name: "Trip to Bali", status: "ACTIVE" },
      ],
    };

    const r0 = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      { merchantName: "John Wick", category: "Groceries", date: "2026-12-24" },
      allGroupsSnapshot,
    );
    expect(r0.nextSession?.stepIndex).toBe(-1);
    expect(r0.nextSession?.values).toMatchObject({
      description: "John Wick",
      category: "Groceries",
      expenseDate: "2026-12-24",
    });

    // Picking the split group skips Merchant (already filled) and jumps to Amount
    const r1 = advanceGuidedFlow(r0.nextSession!, GROUP_ID, allGroupsSnapshot);
    expect(r1.nextSession?.stepIndex).toBe(1);
    expect(r1.promptMeta?.fieldLabel).toBe("Amount");

    // Entering amount skips Category & Date (already filled) and emits ACTION_PROPOSAL
    const r2 = advanceGuidedFlow(r1.nextSession!, "45.00", allGroupsSnapshot);
    expect(r2.nextSession).toBeNull();
    expect(r2.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(
      JSON.parse(r2.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
      groupId: GROUP_ID,
      description: "John Wick",
      amountCents: 4500,
      category: "Groceries",
      expenseDate: "2026-12-24",
    });

    // Matching group by name (instead of UUID) + vendor alias resolves immediately when complete
    const byName = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      {
        groupName: "Trip to Bali",
        vendor: "Whole Foods",
        amount: "19.50",
        category: "Groceries",
        expenseDate: "2026-12-24",
      },
      allGroupsSnapshot,
    );
    expect(byName.nextSession).toBeNull();
    expect(byName.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(
      JSON.parse(byName.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
      groupId: GROUP_ID,
      description: "Whole Foods",
      amountCents: 1950,
      category: "Groceries",
      expenseDate: "2026-12-24",
    });
  });

  it("respects preconditions such as locked cycle on CREATE_EXPENSE", () => {
    const res = hydrateGuidedFlow(
      "CREATE_EXPENSE",
      { description: "Milk", amount: "4.00" },
      makeSnapshot({ isCycleLocked: true }),
    );
    expect(res.nextSession).toBeNull();
    expect(res.promptMeta).toBeNull();
    expect(res.reply.message).toContain("locked");
  });

  it("pre-fills CREATE_GROUP and jumps to the first missing field", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      pathname: "/split-groups",
    });
    const res = hydrateGuidedFlow(
      "CREATE_GROUP",
      {
        name: "Ski Trip",
        baseCurrency: "EUR",
      },
      snapshot,
    );
    expect(res.nextSession?.stepIndex).toBe(2);
    expect(res.promptMeta?.fieldLabel).toBe("Category");
    expect(res.nextSession?.values).toMatchObject({
      name: "Ski Trip",
      baseCurrency: "EUR",
    });
  });
});

describe("hydrateFlowFromProposal", () => {
  it("hydrates a CREATE_EXPENSE proposal back into step 0 with defaultValue pre-populated", () => {
    const snapshot = makeSnapshot();
    const proposal: HelperActionProposalResource = {
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      title: "Add shared expense",
      targetMethod: "POST",
      targetEndpoint: "/api/expenses",
      confirmLabel: "Save expense",
      payloadJson: JSON.stringify({
        groupId: GROUP_ID,
        description: "Sushi Bar",
        category: "Dining & Social",
        amountCents: 4550,
        expenseDate: "2026-12-18",
      }),
      previewFields: [],
    };

    const hydrated = hydrateFlowFromProposal(proposal, snapshot);
    expect(hydrated).not.toBeNull();
    expect(hydrated?.nextSession?.action).toBe("CREATE_EXPENSE");
    expect(hydrated?.nextSession?.stepIndex).toBe(0);
    expect(hydrated?.promptMeta?.fieldLabel).toBe("Merchant or description");
    expect(hydrated?.promptMeta?.defaultValue).toBe("Sushi Bar");

    const step1 = advanceGuidedFlow(
      hydrated!.nextSession!,
      "Sushi Bar",
      snapshot,
    );
    expect(step1.promptMeta?.defaultValue).toBe("45.50");
  });

  it("hydrates UPDATE_USER_SETTINGS notificationPrefs proposal into step 0", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SETTINGS,
      pathname: "/settings",
    });
    const proposal: HelperActionProposalResource = {
      actionType: HELPER_ACTION_TYPE.UPDATE_USER_SETTINGS,
      title: "Update user settings",
      targetMethod: "PATCH",
      targetEndpoint: "/api/users/me/settings",
      confirmLabel: "Save settings",
      payloadJson: JSON.stringify({
        notificationPrefs: { smsNudgesOptIn: true },
      }),
      previewFields: [],
    };

    const hydrated = hydrateFlowFromProposal(proposal, snapshot);
    expect(hydrated?.nextSession?.action).toBe("UPDATE_USER_SETTINGS");
    expect(hydrated?.nextSession?.stepIndex).toBe(0);
    expect(hydrated?.promptMeta?.defaultValue).toBe("smsNudgesOptIn");
  });

  it("delegates UPDATE_EXPENSE proposal to hydrateEditFlow at step 3 with formatted defaultValue", () => {
    const snapshot = makeSnapshot();
    const proposal: HelperActionProposalResource = {
      actionType: HELPER_ACTION_TYPE.UPDATE_EXPENSE,
      title: "Edit expense",
      targetMethod: "PATCH",
      targetEndpoint: `/api/expenses/${EXPENSE_ID_1}`,
      confirmLabel: "Save changes",
      payloadJson: JSON.stringify({
        groupId: GROUP_ID,
        expenseId: EXPENSE_ID_1,
        amountCents: 12000,
      }),
      previewFields: [],
    };

    const hydrated = hydrateFlowFromProposal(proposal, snapshot);
    expect(hydrated?.nextSession?.action).toBe("EDIT_EXPENSE");
    expect(hydrated?.nextSession?.stepIndex).toBe(3);
    expect(hydrated?.promptMeta?.fieldLabel).toBe("New amount");
    expect(hydrated?.promptMeta?.defaultValue).toBe("120.00");
  });

  it("returns null for invalid JSON or unknown actionType", () => {
    const snapshot = makeSnapshot();
    const badJson: HelperActionProposalResource = {
      actionType: HELPER_ACTION_TYPE.CREATE_EXPENSE,
      title: "Broken",
      targetMethod: "POST",
      targetEndpoint: "/api/expenses",
      confirmLabel: "Save",
      payloadJson: "{not-json",
      previewFields: [],
    };
    expect(hydrateFlowFromProposal(badJson, snapshot)).toBeNull();

    const unknownAction = {
      ...badJson,
      actionType:
        "UNKNOWN_ACTION" as HelperActionProposalResource["actionType"],
      payloadJson: "{}",
    };
    expect(hydrateFlowFromProposal(unknownAction, snapshot)).toBeNull();
  });
});
