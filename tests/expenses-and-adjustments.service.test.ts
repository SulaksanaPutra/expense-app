import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { SPLIT_METHOD } from "@/types";

const { getClientMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
  },
}));

import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
  resolveSplitBreakdown,
} from "@/lib/expense-splits";
import { expenseAdjustmentsService } from "@/services/expense-adjustments.service";
import { expenseRevisionsService } from "@/services/expense-revisions.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

function createMockBuilder(resultQueue: MockSupabaseResult[]) {
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const nextResult = () =>
    resultQueue.length > 0
      ? (resultQueue.shift() as MockSupabaseResult)
      : { data: null, error: null };

  const builder: Record<string, unknown> = {};
  for (const method of [
    "select",
    "insert",
    "update",
    "delete",
    "eq",
    "neq",
    "in",
    "is",
    "ilike",
    "order",
    "limit",
    "range",
    "single",
    "maybeSingle",
  ]) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (
    onFulfilled?: (value: unknown) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(nextResult()).then(onFulfilled, onRejected);

  return { builder, calls };
}

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const { builder, calls } = createMockBuilder(resultQueue);
  const rawClient = {
    from: vi.fn((table: string) => {
      calls.push({ method: "from", args: [table] });
      return builder;
    }),
    rpc: vi.fn((fn: string, args?: unknown) => {
      calls.push({ method: "rpc", args: [fn, args] });
      return builder;
    }),
  };

  return {
    client: wrapSupabaseClient(rawClient),
    calls,
  };
}

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_1_ID = "22222222-2222-4222-8222-222222222222";
const USER_2_ID = "33333333-3333-4333-8333-333333333333";
const USER_3_ID = "44444444-4444-4444-8444-444444444444";
const EXPENSE_ID = "55555555-5555-4555-8555-555555555555";
const REVISION_ID = "66666666-6666-4666-8666-666666666666";

describe("expensesService split-math penny-rounding", () => {
  it("distributes equal split penny remainder to payer first", () => {
    const breakdown = computeEqualSplit({
      amountCents: 1000,
      paidBy: USER_2_ID,
      participantIds: [USER_1_ID, USER_2_ID, USER_3_ID],
    });

    expect(breakdown).toEqual([
      { user_id: USER_1_ID, share_cents: 333, percentage: 33.33 },
      { user_id: USER_2_ID, share_cents: 334, percentage: 33.34 },
      { user_id: USER_3_ID, share_cents: 333, percentage: 33.33 },
    ]);
    expect(breakdown.reduce((sum, item) => sum + item.share_cents, 0)).toBe(1000);
  });

  it("supports negative equal splits for post-lock adjustments", () => {
    const breakdown = computeEqualSplit({
      amountCents: -100,
      paidBy: USER_1_ID,
      participantIds: [USER_1_ID, USER_2_ID, USER_3_ID],
    });

    expect(breakdown.map((b) => b.share_cents)).toEqual([-34, -33, -33]);
    expect(breakdown.reduce((sum, item) => sum + item.share_cents, 0)).toBe(-100);
  });

  it("computes deterministic percentage and shares splits and rejects mismatches", () => {
    const pct = computePercentageSplit({
      amountCents: 101,
      paidBy: USER_1_ID,
      participants: [
        { userId: USER_1_ID, percentage: 50 },
        { userId: USER_2_ID, percentage: 50 },
      ],
    });
    expect(pct).toEqual([
      { user_id: USER_1_ID, share_cents: 51, percentage: 50 },
      { user_id: USER_2_ID, share_cents: 50, percentage: 50 },
    ]);

    const shares = computeSharesSplit({
      amountCents: 1000,
      paidBy: USER_2_ID,
      participants: [
        { userId: USER_1_ID, shares: 1 },
        { userId: USER_2_ID, shares: 2 },
      ],
    });
    expect(shares.map((s) => s.share_cents)).toEqual([333, 667]);

    expect(() =>
      resolveSplitBreakdown({
        amountCents: 1000,
        splitMethod: SPLIT_METHOD.EXACT,
        activeMemberIds: [USER_1_ID, USER_2_ID],
        splitBreakdown: [
          { user_id: USER_1_ID, share_cents: 500 },
          { user_id: USER_2_ID, share_cents: 400 },
        ],
      }),
    ).toThrow(ValidationDomainError);
  });
});

describe("expenseRevisionsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("fetches latest revision with is_latest = true", async () => {
    const revisionRow = {
      id: REVISION_ID,
      expense_id: EXPENSE_ID,
      updated_by: USER_1_ID,
      old_snapshot: {
        description: "Old Dinner",
        category: "Dining & Social",
        amount_cents: 1000,
        currency: "USD",
        expense_date: "2026-12-01",
        split_method: SPLIT_METHOD.EQUAL,
        paid_by: USER_1_ID,
      },
      new_snapshot: {
        description: "Updated Dinner",
        category: "Dining & Social",
        amount_cents: 1500,
        currency: "USD",
        expense_date: "2026-12-01",
        split_method: SPLIT_METHOD.EQUAL,
        paid_by: USER_1_ID,
      },
      is_latest: true,
      created_at: "2026-12-02T00:00:00Z",
    };

    const { client, calls } = createWrappedMockClient([
      { data: revisionRow, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const latest = await expenseRevisionsService.getLatestByExpense(EXPENSE_ID);
    expect(latest.is_latest).toBe(true);
    expect(calls).toContainEqual({ method: "eq", args: ["is_latest", true] });
  });

  it("throws RecordNotFoundError when no latest revision exists", async () => {
    const { client } = createWrappedMockClient([{ data: null, error: null }]);
    getClientMock.mockResolvedValue(client);

    await expect(
      expenseRevisionsService.getLatestByExpense(EXPENSE_ID),
    ).rejects.toThrow(RecordNotFoundError);
  });
});

describe("expenseAdjustmentsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("queries expenseAdjustmentsService by expenseId", async () => {
    const { client, calls } = createWrappedMockClient([{ data: [], error: null }]);
    getClientMock.mockResolvedValue(client);

    await expect(
      expenseAdjustmentsService.list(GROUP_ID, { expenseId: EXPENSE_ID }),
    ).rejects.toThrow(RecordNotFoundError);
    expect(calls).toContainEqual({ method: "eq", args: ["expense_id", EXPENSE_ID] });
  });
});
