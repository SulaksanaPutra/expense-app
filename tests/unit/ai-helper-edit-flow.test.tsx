import { describe, expect, it } from "vitest";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import {
  GROUP_STATUS,
  HELPER_ACTION_TYPE,
  HELPER_PAGE_ID,
  HELPER_RESPONSE_KIND,
  MEMBER_ROLE,
} from "@/types";
import {
  advanceEditFlow,
  detectEditFlowIntent,
  hydrateEditFlow,
  searchTopExpenses,
  searchTopGroups,
  searchTopHandles,
  startEditFlow,
} from "@/components/shell/utils/ai-helper-edit-flow";

const GROUP_ID_1 = "11111111-1111-4111-8111-111111111111";
const GROUP_ID_2 = "22222222-2222-4222-8222-222222222222";
const GROUP_ID_3 = "33333333-3333-4333-8333-333333333333";
const GROUP_ID_4 = "44444444-4444-4444-8444-444444444444";

const EXP_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const EXP_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const EXP_3 = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const EXP_4 = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";

const HANDLE_1 = "55555555-5555-4555-8555-555555555551";
const HANDLE_2 = "55555555-5555-4555-8555-555555555552";
const HANDLE_3 = "55555555-5555-4555-8555-555555555553";
const HANDLE_4 = "55555555-5555-4555-8555-555555555554";

const EXIT_PROMPT_FRAGMENT =
  'Would you like to exit this guided form? Click Cancel or type "exit" to return to chat.';

function makeSnapshot(
  overrides: Partial<HelperPageSnapshotRequest> = {},
): HelperPageSnapshotRequest {
  return {
    pageId: HELPER_PAGE_ID.EXPENSES,
    pathname: "/expenses",
    activeGroupId: GROUP_ID_1,
    activeGroupName: "Apt 4B Roommates",
    activeGroupStatus: GROUP_STATUS.ACTIVE,
    currentUserRole: MEMBER_ROLE.ADMIN,
    cycleSlug: "2026-12",
    currency: "USD",
    isCycleLocked: false,
    visibleKpis: [],
    activeFilterSummary: null,
    groups: [
      { id: GROUP_ID_1, name: "Apt 4B Roommates", status: "ACTIVE" },
      { id: GROUP_ID_2, name: "Bali Trip", status: "ACTIVE" },
      { id: GROUP_ID_3, name: "Tokyo Foodies", status: "ACTIVE" },
      { id: GROUP_ID_4, name: "Weekend Cabin", status: "ACTIVE" },
    ],
    expenses: [
      { id: EXP_1, description: "Costco Groceries", amountCents: 12000 },
      { id: EXP_2, description: "Sushi Dinner", amountCents: 6550 },
      { id: EXP_3, description: "Electric Bill", amountCents: 9400 },
      { id: EXP_4, description: "Coffee Beans", amountCents: 1850 },
    ],
    settlements: [],
    settlementHandles: [
      { id: HANDLE_1, provider: "VENMO", handle: "@alex-venmo" },
      { id: HANDLE_2, provider: "PAYPAL", handle: "alex@paypal.com" },
      { id: HANDLE_3, provider: "WISE", handle: "@alex-wise" },
      { id: HANDLE_4, provider: "ZELLE", handle: "alex@zelle.com" },
    ],
    ...overrides,
  };
}

describe("Top-3 search helpers", () => {
  it("searchTopExpenses matches case-insensitively, caps at 3, and falls back when unmatched", () => {
    const snapshot = makeSnapshot();

    const exact = searchTopExpenses("SUSHI", snapshot);
    expect(exact.hadExactMatches).toBe(true);
    expect(exact.matches).toHaveLength(1);
    expect(exact.matches[0]?.value).toBe(EXP_2);

    const broad = searchTopExpenses("USD", snapshot);
    expect(broad.hadExactMatches).toBe(true);
    expect(broad.matches).toHaveLength(3);

    const fallback = searchTopExpenses("nonexistent-xyz", snapshot);
    expect(fallback.hadExactMatches).toBe(false);
    expect(fallback.matches).toHaveLength(3);
  });

  it("searchTopGroups matches case-insensitively, caps at 3, and falls back when unmatched", () => {
    const snapshot = makeSnapshot();

    const exact = searchTopGroups("bali", snapshot);
    expect(exact.hadExactMatches).toBe(true);
    expect(exact.matches[0]?.value).toBe(GROUP_ID_2);

    const fallback = searchTopGroups("zzzz-no-match", snapshot);
    expect(fallback.hadExactMatches).toBe(false);
    expect(fallback.matches).toHaveLength(3);
  });

  it("searchTopHandles matches case-insensitively, caps at 3, and falls back when unmatched", () => {
    const snapshot = makeSnapshot();

    const exact = searchTopHandles("wise", snapshot);
    expect(exact.hadExactMatches).toBe(true);
    expect(exact.matches).toHaveLength(1);
    expect(exact.matches[0]?.value).toBe(HANDLE_3);

    const fallback = searchTopHandles("no-such-handle", snapshot);
    expect(fallback.hadExactMatches).toBe(false);
    expect(fallback.matches).toHaveLength(3);
  });
});

describe("detectEditFlowIntent", () => {
  it("detects page-scoped edit intents", () => {
    expect(detectEditFlowIntent("Edit an expense", "expenses")).toBe(
      "EDIT_EXPENSE",
    );
    expect(detectEditFlowIntent("update expense", "expenses")).toBe(
      "EDIT_EXPENSE",
    );
    expect(detectEditFlowIntent("Edit a group", "split-groups")).toBe(
      "EDIT_GROUP",
    );
    expect(detectEditFlowIntent("modify split group", "split-groups")).toBe(
      "EDIT_GROUP",
    );
    expect(detectEditFlowIntent("Edit a handle", "settings")).toBe(
      "EDIT_SETTLEMENT_HANDLE",
    );
    expect(detectEditFlowIntent("update settlement handle", "settings")).toBe(
      "EDIT_SETTLEMENT_HANDLE",
    );
  });

  it("returns null on wrong page or unrelated input", () => {
    expect(detectEditFlowIntent("Edit an expense", "dashboard")).toBeNull();
    expect(detectEditFlowIntent("Edit a group", "expenses")).toBeNull();
    expect(detectEditFlowIntent("hello", "expenses")).toBeNull();
  });
});

describe("startEditFlow guards", () => {
  it("blocks EDIT_EXPENSE on locked billing cycles", () => {
    const result = startEditFlow(
      "EDIT_EXPENSE",
      makeSnapshot({ isCycleLocked: true }),
    );
    expect(result.nextSession).toBeNull();
    expect(result.promptMeta).toBeNull();
    expect(result.reply.message.toLowerCase()).toContain("locked");
  });

  it("blocks EDIT_EXPENSE when group is archived or missing", () => {
    const archived = startEditFlow(
      "EDIT_EXPENSE",
      makeSnapshot({ activeGroupStatus: GROUP_STATUS.ARCHIVED }),
    );
    expect(archived.nextSession).toBeNull();
    expect(archived.reply.message.toLowerCase()).toContain("archived");

    const noGroup = startEditFlow(
      "EDIT_EXPENSE",
      makeSnapshot({ activeGroupId: null }),
    );
    expect(noGroup.nextSession).toBeNull();
    expect(noGroup.reply.message).toContain(
      "Select a specific split group first",
    );
  });

  it("blocks start when entity list is empty", () => {
    expect(
      startEditFlow("EDIT_EXPENSE", makeSnapshot({ expenses: [] })).nextSession,
    ).toBeNull();
    expect(
      startEditFlow("EDIT_GROUP", makeSnapshot({ groups: [] })).nextSession,
    ).toBeNull();
    expect(
      startEditFlow(
        "EDIT_SETTLEMENT_HANDLE",
        makeSnapshot({ settlementHandles: [] }),
      ).nextSession,
    ).toBeNull();
  });
});

describe("advanceEditFlow", () => {
  it("completes EDIT_EXPENSE search -> select row -> select field -> value -> ACTION_PROPOSAL and shows strict exit prompt on invalid input", () => {
    const snapshot = makeSnapshot();
    const s0 = startEditFlow("EDIT_EXPENSE", snapshot);
    expect(s0.promptMeta?.inputKind).toBe("text");

    const s1 = advanceEditFlow(s0.nextSession!, "sushi", snapshot);
    expect(s1.promptMeta?.inputKind).toBe("select");
    expect(s1.promptMeta?.options).toHaveLength(1);

    const invalidPick = advanceEditFlow(
      s1.nextSession!,
      "not-an-option",
      snapshot,
    );
    expect(invalidPick.nextSession?.stepIndex).toBe(1);
    expect(invalidPick.reply.message).toContain(EXIT_PROMPT_FRAGMENT);

    const s2 = advanceEditFlow(s1.nextSession!, EXP_2, snapshot);
    expect(s2.promptMeta?.inputKind).toBe("select");

    const invalidField = advanceEditFlow(
      s2.nextSession!,
      "unknownField",
      snapshot,
    );
    expect(invalidField.nextSession?.stepIndex).toBe(2);
    expect(invalidField.reply.message).toContain(EXIT_PROMPT_FRAGMENT);

    const s3 = advanceEditFlow(s2.nextSession!, "amountCents", snapshot);
    expect(s3.promptMeta?.inputKind).toBe("amount");

    const invalid = advanceEditFlow(s3.nextSession!, "-10", snapshot);
    expect(invalid.nextSession?.stepIndex).toBe(3);
    expect(invalid.reply.message.toLowerCase()).toContain("positive amount");
    expect(invalid.reply.message).toContain(EXIT_PROMPT_FRAGMENT);

    const done = advanceEditFlow(s3.nextSession!, "72.25", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.promptMeta).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.UPDATE_EXPENSE,
    );
    expect(done.reply.actionProposal?.targetEndpoint).toBe(
      `/api/expenses/${EXP_2}`,
    );
    expect(
      JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
      groupId: GROUP_ID_1,
      amountCents: 7225,
    });
  });

  it("completes EDIT_GROUP search -> select row -> select field -> value -> ACTION_PROPOSAL with strict exit prompt", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      pathname: "/split-groups",
    });
    const s0 = startEditFlow("EDIT_GROUP", snapshot);
    expect(s0.promptMeta?.inputKind).toBe("text");

    const s1 = advanceEditFlow(s0.nextSession!, "bali", snapshot);
    expect(s1.promptMeta?.inputKind).toBe("select");

    const s2 = advanceEditFlow(s1.nextSession!, GROUP_ID_2, snapshot);
    expect(s2.promptMeta?.inputKind).toBe("select");

    const s3 = advanceEditFlow(s2.nextSession!, "cycleResetDay", snapshot);
    expect(s3.promptMeta?.inputKind).toBe("number");

    const invalid = advanceEditFlow(s3.nextSession!, "31", snapshot);
    expect(invalid.nextSession?.stepIndex).toBe(3);
    expect(invalid.reply.message).toContain("1 and 28");
    expect(invalid.reply.message).toContain(EXIT_PROMPT_FRAGMENT);

    const done = advanceEditFlow(s3.nextSession!, "15", snapshot);
    expect(done.nextSession).toBeNull();
    expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
    expect(done.reply.actionProposal?.actionType).toBe(
      HELPER_ACTION_TYPE.UPDATE_GROUP,
    );
    expect(done.reply.actionProposal?.targetEndpoint).toBe(
      `/api/groups/${GROUP_ID_2}`,
    );
    expect(
      JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
    ).toMatchObject({
      cycleResetDay: 15,
    });
  });

  it("cancels cleanly mid-flow", () => {
    const snapshot = makeSnapshot();
    const s0 = startEditFlow("EDIT_EXPENSE", snapshot);
    const cancelled = advanceEditFlow(s0.nextSession!, "cancel", snapshot);
    expect(cancelled.nextSession).toBeNull();
    expect(cancelled.promptMeta).toBeNull();
    expect(cancelled.reply.message).toContain("Cancelled");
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
    { currency: "KRW", raw: "₩25,000", expectedCents: 25000 },
    { currency: "VND", raw: "₫150.000", expectedCents: 150000 },
  ])(
    "accepts multi-currency EDIT_EXPENSE amount '$raw' ($currency) -> $expectedCents",
    ({ currency, raw, expectedCents }) => {
      const snapshot = makeSnapshot({ currency });
      const s0 = startEditFlow("EDIT_EXPENSE", snapshot);
      const s1 = advanceEditFlow(s0.nextSession!, "sushi", snapshot);
      const s2 = advanceEditFlow(s1.nextSession!, EXP_2, snapshot);
      const s3 = advanceEditFlow(s2.nextSession!, "amountCents", snapshot);
      const done = advanceEditFlow(s3.nextSession!, raw, snapshot);

      expect(done.nextSession).toBeNull();
      expect(done.promptMeta).toBeNull();
      expect(done.reply.kind).toBe(HELPER_RESPONSE_KIND.ACTION_PROPOSAL);
      expect(
        JSON.parse(done.reply.actionProposal?.payloadJson ?? "{}"),
      ).toMatchObject({
        groupId: GROUP_ID_1,
        amountCents: expectedCents,
      });
    },
  );

  it.each([
    { currency: "EUR", badAmount: "-€5.00" },
    { currency: "EUR", badAmount: "+€5.00" },
    { currency: "IDR", badAmount: "Rp 50.50" },
    { currency: "IDR", badAmount: "0" },
    { currency: "USD", badAmount: "12.345" },
    { currency: "EUR", badAmount: "1.234.56" },
  ])(
    "re-asks on invalid multi-currency EDIT_EXPENSE amount '$badAmount' ($currency)",
    ({ currency, badAmount }) => {
      const snapshot = makeSnapshot({ currency });
      const s0 = startEditFlow("EDIT_EXPENSE", snapshot);
      const s1 = advanceEditFlow(s0.nextSession!, "sushi", snapshot);
      const s2 = advanceEditFlow(s1.nextSession!, EXP_2, snapshot);
      const s3 = advanceEditFlow(s2.nextSession!, "amountCents", snapshot);
      const retry = advanceEditFlow(s3.nextSession!, badAmount, snapshot);

      expect(retry.nextSession?.stepIndex).toBe(3);
      expect(retry.promptMeta?.fieldLabel).toBe("New amount");
      expect(retry.reply.message.toLowerCase()).toContain("positive amount");
      expect(retry.reply.message).toContain(EXIT_PROMPT_FRAGMENT);
    },
  );
});

describe("hydrateEditFlow", () => {
  it("pre-fills known expenseId without field and jumps to step 2 (Field to update)", () => {
    const snapshot = makeSnapshot();
    const res = hydrateEditFlow("EDIT_EXPENSE", { expenseId: EXP_2 }, snapshot);
    expect(res.nextSession?.stepIndex).toBe(2);
    expect(res.nextSession?.values).toMatchObject({ expenseId: EXP_2 });
    expect(res.promptMeta?.fieldLabel).toBe("Field to update");
    expect(res.promptMeta?.inputKind).toBe("select");
  });

  it("pre-fills expenseId + amountCents and jumps to step 3 with formatted defaultValue", () => {
    const snapshot = makeSnapshot();
    const res = hydrateEditFlow(
      "EDIT_EXPENSE",
      { expenseId: EXP_2, field: "amountCents", amountCents: "6550" },
      snapshot,
    );
    expect(res.nextSession?.stepIndex).toBe(3);
    expect(res.promptMeta?.fieldLabel).toBe("New amount");
    expect(res.promptMeta?.inputKind).toBe("amount");
    expect(res.promptMeta?.defaultValue).toBe("65.50");
  });

  it("pre-fills groupId + field + value and jumps to step 3", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SPLIT_GROUPS,
      pathname: "/split-groups",
    });
    const res = hydrateEditFlow(
      "EDIT_GROUP",
      { groupId: GROUP_ID_2, field: "cycleResetDay", cycleResetDay: "12" },
      snapshot,
    );
    expect(res.nextSession?.stepIndex).toBe(3);
    expect(res.promptMeta?.fieldLabel).toBe("New cycle reset day");
    expect(res.promptMeta?.defaultValue).toBe("12");
  });

  it("pre-fills handleId without field and jumps to step 2", () => {
    const snapshot = makeSnapshot({
      pageId: HELPER_PAGE_ID.SETTINGS,
      pathname: "/settings",
    });
    const res = hydrateEditFlow(
      "EDIT_SETTLEMENT_HANDLE",
      { handleId: HANDLE_3 },
      snapshot,
    );
    expect(res.nextSession?.stepIndex).toBe(2);
    expect(res.nextSession?.values).toMatchObject({ handleId: HANDLE_3 });
    expect(res.promptMeta?.fieldLabel).toBe("Field to update");
  });

  it("falls back to step 0 when entity ID is not found in snapshot", () => {
    const res = hydrateEditFlow(
      "EDIT_EXPENSE",
      { expenseId: "99999999-9999-4999-8999-999999999999" },
      makeSnapshot(),
    );
    expect(res.nextSession?.stepIndex).toBe(0);
    expect(res.promptMeta?.fieldLabel).toBe("Search expense");
  });

  it("respects locked cycle precondition guard", () => {
    const res = hydrateEditFlow(
      "EDIT_EXPENSE",
      { expenseId: EXP_2 },
      makeSnapshot({ isCycleLocked: true }),
    );
    expect(res.nextSession).toBeNull();
    expect(res.promptMeta).toBeNull();
    expect(res.reply.message.toLowerCase()).toContain("locked");
  });
});
