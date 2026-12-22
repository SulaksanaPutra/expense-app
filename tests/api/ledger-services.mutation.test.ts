import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  BILLING_CYCLE_STATUS,
  EXPENSE_ADJUSTMENT_TABLE,
  EXPENSE_OWNERSHIP_FILTER,
  EXPENSE_REPORT_FILTER,
  EXPENSE_REPORT_TABLE,
  EXPENSE_REVISION_TABLE,
  EXPENSE_SORT_BY,
  EXPENSE_TABLE,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  SPLIT_METHOD,
  type BillingCycle,
  type Expense,
  type ExpenseAdjustment,
  type ExpenseReport,
  type ExpenseReportInsert,
  type ExpenseRevision,
  type Settlement,
} from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

const { getClientMock, getAdminClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getAdminClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
    getUserId: getUserIdMock,
  },
}));

import { billingCyclesService } from "@/services/billing-cycles.service";
import { expenseAdjustmentsService } from "@/services/expense-adjustments.service";
import { expenseReportsService } from "@/services/expense-reports.service";
import { expenseRevisionsService } from "@/services/expense-revisions.service";
import { expensesService } from "@/services/expenses.service";
import { settlementsService } from "@/services/settlements.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallEntry = { method: string; args: unknown[] };

const BUILDER_METHODS = [
  "select",
  "insert",
  "update",
  "upsert",
  "delete",
  "eq",
  "neq",
  "in",
  "is",
  "gte",
  "lt",
  "lte",
  "ilike",
  "or",
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createMockSupabase(results: MockSupabaseResult[]) {
  const calls: CallEntry[] = [];
  const queue = [...results];
  const nextResult = (): MockSupabaseResult =>
    queue.length > 0
      ? (queue.shift() as MockSupabaseResult)
      : { data: null, error: null };

  const builder: Record<string, unknown> = {};
  for (const method of BUILDER_METHODS) {
    builder[method] = vi.fn((...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    });
  }
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(nextResult()).then(onFulfilled, onRejected);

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

  return { client: wrapSupabaseClient(rawClient), calls };
}

function mockUserClient(results: MockSupabaseResult[]): CallEntry[] {
  const { client, calls } = createMockSupabase(results);
  getClientMock.mockResolvedValueOnce(client);
  return calls;
}

function mockAdminClient(results: MockSupabaseResult[]): CallEntry[] {
  const { client, calls } = createMockSupabase(results);
  getAdminClientMock.mockResolvedValueOnce(client);
  return calls;
}

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_1 = "22222222-2222-4222-8222-222222222222";
const USER_2 = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const EXPENSE_ID_2 = "44444444-4444-4444-8444-444444444445";
const CYCLE_ID = "55555555-5555-4555-8555-555555555555";
const ADJUSTMENT_ID = "66666666-6666-4666-8666-666666666666";
const REVISION_ID = "77777777-7777-4777-8777-777777777777";
const SETTLEMENT_ID = "88888888-8888-4888-8888-888888888888";
const TS = "2026-12-01T10:00:00.000Z";

const SAMPLE_CYCLE: BillingCycle = {
  id: CYCLE_ID,
  group_id: GROUP_ID,
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  status: BILLING_CYCLE_STATUS.OPEN,
  closed_by: null,
  closed_at: null,
  created_at: TS,
};

const SAMPLE_ADJUSTMENT: ExpenseAdjustment = {
  id: ADJUSTMENT_ID,
  group_id: GROUP_ID,
  expense_id: EXPENSE_ID,
  created_by: USER_1,
  paid_by: USER_1,
  reason: "Receipt updated",
  delta_cents: 500,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: 250 },
    { user_id: USER_2, share_cents: 250 },
  ],
  adjusted_at: TS,
};

const SAMPLE_REVISION: ExpenseRevision = {
  id: REVISION_ID,
  expense_id: EXPENSE_ID,
  updated_by: USER_1,
  old_snapshot: {},
  new_snapshot: {},
  is_latest: true,
  created_at: TS,
};

const SAMPLE_EXPENSE: Expense = {
  id: EXPENSE_ID,
  group_id: GROUP_ID,
  created_by: USER_1,
  paid_by: USER_1,
  description: "Weekly groceries",
  category: "Food",
  expense_date: TS,
  amount_cents: 5000,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: 2500 },
    { user_id: USER_2, share_cents: 2500 },
  ],
  receipt_url: null,
  is_locked: false,
  deleted_at: null,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_REPORT_1: ExpenseReport = {
  expense_id: EXPENSE_ID,
  group_id: GROUP_ID,
  cycle_slug: "2026-12",
  expense_date: "2026-12-02T00:00:00.000Z",
  category: "Food",
  paid_by: USER_1,
  description: "Groceries",
  amount_cents: 5000,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  is_locked: false,
  synced_at: "2026-12-02T12:00:00.000Z",
};

const SAMPLE_REPORT_2: ExpenseReport = {
  ...SAMPLE_REPORT_1,
  expense_id: EXPENSE_ID_2,
  description: "Dinner",
  synced_at: "2026-12-05T12:00:00.000Z",
};

const SAMPLE_SETTLEMENT: Settlement = {
  id: SETTLEMENT_ID,
  group_id: GROUP_ID,
  payer_id: USER_2,
  recipient_id: USER_1,
  amount_cents: 2500,
  currency: "USD",
  payment_rail: PAYMENT_RAIL.VENMO,
  settlement_handle_id: null,
  status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
  confirmed_by: null,
  confirmed_at: null,
  settled_at: "2026-12-10T10:00:00.000Z",
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_1);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("billingCyclesService mutation coverage", () => {
  it("listByGroup queries billing_cycles ordered by period_start desc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_CYCLE], error: null }]);
    const result = await billingCyclesService.listByGroup(GROUP_ID);

    expect(result).toEqual([SAMPLE_CYCLE]);
    expect(calls).toEqual([
      { method: "from", args: ["billing_cycles"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "order", args: ["period_start", { ascending: false }] },
    ]);
  });

  it("getById filters by cycleId only when groupId is omitted", async () => {
    const calls = mockUserClient([{ data: SAMPLE_CYCLE, error: null }]);
    const result = await billingCyclesService.getById(CYCLE_ID);

    expect(result).toEqual(SAMPLE_CYCLE);
    expect(calls).toEqual([
      { method: "from", args: ["billing_cycles"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", CYCLE_ID] },
      { method: "single", args: [] },
    ]);
  });

  it("getById applies group_id filter when groupId is provided", async () => {
    const calls = mockUserClient([{ data: SAMPLE_CYCLE, error: null }]);
    const result = await billingCyclesService.getById(CYCLE_ID, GROUP_ID);

    expect(result).toEqual(SAMPLE_CYCLE);
    expect(calls).toEqual([
      { method: "from", args: ["billing_cycles"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", CYCLE_ID] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "single", args: [] },
    ]);
  });

  it("getOpenByGroup queries latest open billing cycle with limit 1 and single", async () => {
    const calls = mockUserClient([{ data: SAMPLE_CYCLE, error: null }]);
    const result = await billingCyclesService.getOpenByGroup(GROUP_ID);

    expect(result).toEqual(SAMPLE_CYCLE);
    expect(calls).toEqual([
      { method: "from", args: ["billing_cycles"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "eq", args: ["status", BILLING_CYCLE_STATUS.OPEN] },
      { method: "order", args: ["period_start", { ascending: false }] },
      { method: "limit", args: [1] },
      { method: "single", args: [] },
    ]);
  });
});

describe("expenseAdjustmentsService mutation coverage", () => {
  it("list queries expense_adjustments without expenseId filter by default", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_ADJUSTMENT], error: null }]);
    const result = await expenseAdjustmentsService.list(GROUP_ID);

    expect(result).toEqual([SAMPLE_ADJUSTMENT]);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "order", args: ["adjusted_at", { ascending: false }] },
    ]);
  });

  it("list applies expense_id filter when filters.expenseId is set", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_ADJUSTMENT], error: null }]);
    const result = await expenseAdjustmentsService.list(GROUP_ID, {
      expenseId: EXPENSE_ID,
    });

    expect(result).toEqual([SAMPLE_ADJUSTMENT]);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "eq", args: ["expense_id", EXPENSE_ID] },
      { method: "order", args: ["adjusted_at", { ascending: false }] },
    ]);
  });

  it("getById fetches single adjustment by id", async () => {
    const calls = mockUserClient([{ data: SAMPLE_ADJUSTMENT, error: null }]);
    const result = await expenseAdjustmentsService.getById(ADJUSTMENT_ID);

    expect(result).toEqual(SAMPLE_ADJUSTMENT);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", ADJUSTMENT_ID] },
      { method: "single", args: [] },
    ]);
  });
});

describe("expenseRevisionsService mutation coverage", () => {
  it("listByExpense fetches revisions ordered by created_at desc", async () => {
    const calls = mockUserClient([{ data: [SAMPLE_REVISION], error: null }]);
    const result = await expenseRevisionsService.listByExpense(EXPENSE_ID);

    expect(result).toEqual([SAMPLE_REVISION]);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REVISION_TABLE.EXPENSE_REVISIONS] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["expense_id", EXPENSE_ID] },
      { method: "order", args: ["created_at", { ascending: false }] },
    ]);
  });

  it("getLatestByExpense fetches latest revision where is_latest is true", async () => {
    const calls = mockUserClient([{ data: SAMPLE_REVISION, error: null }]);
    const result = await expenseRevisionsService.getLatestByExpense(EXPENSE_ID);

    expect(result).toEqual(SAMPLE_REVISION);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REVISION_TABLE.EXPENSE_REVISIONS] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["expense_id", EXPENSE_ID] },
      { method: "eq", args: ["is_latest", true] },
      { method: "single", args: [] },
    ]);
  });
});

describe("expensesService mutation coverage", () => {
  it("list applies default pagination, ordering, and skips ALL_GROUPS_VALUE filters", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_EXPENSE], error: null, count: null },
    ]);
    const result = await expensesService.list({
      groupId: `  ${ALL_GROUPS_VALUE}  `,
      category: `  ${ALL_GROUPS_VALUE}  `,
      searchQuery: "   ",
    });

    expect(result).toEqual({ expenses: [SAMPLE_EXPENSE], totalCount: 1 });
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_TABLE.EXPENSES] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "is", args: ["deleted_at", null] },
      { method: "order", args: ["expense_date", { ascending: false }] },
      { method: "range", args: [0, 19] },
    ]);
  });

  it("list applies groupId, category, PAID_BY_ME ownership, trimmed searchQuery, and DATE_ASC sort", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_EXPENSE], error: null, count: 7 },
    ]);
    const result = await expensesService.list({
      groupId: ` ${GROUP_ID} `,
      category: " Food ",
      ownership: EXPENSE_OWNERSHIP_FILTER.PAID_BY_ME,
      searchQuery: "  groceries  ",
      sortBy: EXPENSE_SORT_BY.DATE_ASC,
      page: 2,
      pageSize: 10,
    });

    expect(result).toEqual({ expenses: [SAMPLE_EXPENSE], totalCount: 7 });
    expect(getUserIdMock).toHaveBeenCalledTimes(1);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_TABLE.EXPENSES] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "is", args: ["deleted_at", null] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "eq", args: ["category", "Food"] },
      { method: "eq", args: ["paid_by", USER_1] },
      { method: "ilike", args: ["description", "%groceries%"] },
      { method: "order", args: ["expense_date", { ascending: true }] },
      { method: "range", args: [10, 19] },
    ]);
  });

  it("list supports AMOUNT_DESC and AMOUNT_ASC sorting and default empty args", async () => {
    const callsDesc = mockUserClient([
      { data: [SAMPLE_EXPENSE], error: null, count: 1 },
    ]);
    await expensesService.list({ sortBy: EXPENSE_SORT_BY.AMOUNT_DESC });
    expect(callsDesc).toContainEqual({
      method: "order",
      args: ["amount_cents", { ascending: false }],
    });

    const callsAsc = mockUserClient([
      { data: [SAMPLE_EXPENSE], error: null, count: 1 },
    ]);
    await expensesService.list({ sortBy: EXPENSE_SORT_BY.AMOUNT_ASC });
    expect(callsAsc).toContainEqual({
      method: "order",
      args: ["amount_cents", { ascending: true }],
    });

    const callsDefault = mockUserClient([
      { data: [SAMPLE_EXPENSE], error: null, count: 1 },
    ]);
    await expensesService.list();
    expect(callsDefault).toContainEqual({
      method: "order",
      args: ["expense_date", { ascending: false }],
    });
  });

  it("list scopes query with groupIds via .in() before pagination and short-circuits empty groupIds", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_EXPENSE], error: null, count: 5 },
    ]);
    const result = await expensesService.list({
      groupIds: [GROUP_ID],
      page: 2,
      pageSize: 10,
    });
    expect(result).toEqual({ expenses: [SAMPLE_EXPENSE], totalCount: 5 });
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_TABLE.EXPENSES] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "is", args: ["deleted_at", null] },
      { method: "in", args: ["group_id", [GROUP_ID]] },
      { method: "order", args: ["expense_date", { ascending: false }] },
      { method: "range", args: [10, 19] },
    ]);

    getClientMock.mockClear();
    const emptyResult = await expensesService.list({ groupIds: [] });
    expect(emptyResult).toEqual({ expenses: [], totalCount: 0 });
    expect(getClientMock).not.toHaveBeenCalled();
  });

  it("getById filters deleted_at null and optionally groupId", async () => {
    const callsWithoutGroup = mockUserClient([
      { data: SAMPLE_EXPENSE, error: null },
    ]);
    expect(await expensesService.getById(EXPENSE_ID)).toEqual(SAMPLE_EXPENSE);
    expect(callsWithoutGroup).toEqual([
      { method: "from", args: [EXPENSE_TABLE.EXPENSES] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", EXPENSE_ID] },
      { method: "is", args: ["deleted_at", null] },
      { method: "single", args: [] },
    ]);

    const callsWithGroup = mockUserClient([
      { data: SAMPLE_EXPENSE, error: null },
    ]);
    expect(await expensesService.getById(EXPENSE_ID, GROUP_ID)).toEqual(
      SAMPLE_EXPENSE,
    );
    expect(callsWithGroup).toEqual([
      { method: "from", args: [EXPENSE_TABLE.EXPENSES] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", EXPENSE_ID] },
      { method: "is", args: ["deleted_at", null] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "single", args: [] },
    ]);
  });
});

describe("expenseReportsService mutation coverage", () => {
  it("list uses default limit 1000, computes max lastSyncedAt, and handles non-truncated results", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_REPORT_2, SAMPLE_REPORT_1], error: null, count: null },
    ]);
    const result = await expenseReportsService.list();

    expect(result).toEqual({
      reports: [SAMPLE_REPORT_2, SAMPLE_REPORT_1],
      totalCount: 2,
      truncated: false,
      limit: 1000,
      lastSyncedAt: "2026-12-05T12:00:00.000Z",
    });
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["expense_date", { ascending: false }] },
      { method: "range", args: [0, 999] },
    ]);
  });

  it("list computes latest synced_at when newer row comes second and sets truncated=true when count > rows.length", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_REPORT_1, SAMPLE_REPORT_2], error: null, count: 5 },
    ]);
    const result = await expenseReportsService.list({
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      category: "Food",
      paidBy: USER_1,
      searchQuery: "  lunch  ",
      limit: 2.9,
    });

    expect(result).toEqual({
      reports: [SAMPLE_REPORT_1, SAMPLE_REPORT_2],
      totalCount: 5,
      truncated: true,
      limit: 2,
      lastSyncedAt: "2026-12-05T12:00:00.000Z",
    });
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["expense_date", { ascending: false }] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "eq", args: ["cycle_slug", "2026-12"] },
      { method: "eq", args: ["category", "Food"] },
      { method: "eq", args: ["paid_by", USER_1] },
      { method: "ilike", args: ["description", "%lunch%"] },
      { method: "range", args: [0, 1] },
    ]);
  });

  it("list clamps limit to [1, 5000], ignores non-finite limit, ignores ALL category and blank search", async () => {
    const callsLow = mockUserClient([
      { data: [SAMPLE_REPORT_1], error: null, count: 1 },
    ]);
    const lowRes = await expenseReportsService.list({
      limit: 0,
      category: EXPENSE_REPORT_FILTER.ALL,
      searchQuery: "   ",
    });
    expect(lowRes.limit).toBe(1);
    expect(lowRes.truncated).toBe(false);
    expect(callsLow).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["expense_date", { ascending: false }] },
      { method: "range", args: [0, 0] },
    ]);

    const callsHigh = mockUserClient([
      { data: [SAMPLE_REPORT_1], error: null, count: 1 },
    ]);
    const highRes = await expenseReportsService.list({ limit: 99999 });
    expect(highRes.limit).toBe(5000);
    expect(callsHigh).toContainEqual({ method: "range", args: [0, 4999] });

    const callsNan = mockUserClient([
      { data: [SAMPLE_REPORT_1], error: null, count: 1 },
    ]);
    const nanRes = await expenseReportsService.list({ limit: Number.NaN });
    expect(nanRes.limit).toBe(1000);
    expect(callsNan).toContainEqual({ method: "range", args: [0, 999] });
  });

  it("getByExpenseId fetches single report row by expense_id", async () => {
    const calls = mockUserClient([{ data: SAMPLE_REPORT_1, error: null }]);
    const result = await expenseReportsService.getByExpenseId(EXPENSE_ID);

    expect(result).toEqual(SAMPLE_REPORT_1);
    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["expense_id", EXPENSE_ID] },
      { method: "single", args: [] },
    ]);
  });

  it("upsertProjection deduplicates rows by expense_id (last wins) and upserts via admin client", async () => {
    const calls = mockAdminClient([{ data: null, error: null }]);
    const first: ExpenseReportInsert = {
      ...SAMPLE_REPORT_1,
      description: "Old",
    };
    const updated: ExpenseReportInsert = {
      ...SAMPLE_REPORT_1,
      description: "New",
    };
    await expenseReportsService.upsertProjection([
      first,
      SAMPLE_REPORT_2,
      updated,
    ]);

    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      {
        method: "upsert",
        args: [[updated, SAMPLE_REPORT_2], { onConflict: "expense_id" }],
      },
    ]);
  });

  it("deleteByExpenseIds deduplicates and filters falsy ids via admin client", async () => {
    const calls = mockAdminClient([{ data: null, error: null }]);
    await expenseReportsService.deleteByExpenseIds([
      EXPENSE_ID,
      "",
      EXPENSE_ID,
      EXPENSE_ID_2,
    ]);

    expect(calls).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      { method: "delete", args: [] },
      { method: "in", args: ["expense_id", [EXPENSE_ID, EXPENSE_ID_2]] },
    ]);
  });

  it("lockByExpenseIds sets is_locked=true with explicit and default syncedAt via admin client", async () => {
    const callsExplicit = mockAdminClient([{ data: null, error: null }]);
    await expenseReportsService.lockByExpenseIds(
      [EXPENSE_ID, "", EXPENSE_ID],
      TS,
    );
    expect(callsExplicit).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      { method: "update", args: [{ is_locked: true, synced_at: TS }] },
      { method: "in", args: ["expense_id", [EXPENSE_ID]] },
    ]);

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T08:30:00.000Z"));
    const callsDefault = mockAdminClient([{ data: null, error: null }]);
    await expenseReportsService.lockByExpenseIds([EXPENSE_ID_2]);
    expect(callsDefault).toEqual([
      { method: "from", args: [EXPENSE_REPORT_TABLE.EXPENSE_REPORTS] },
      {
        method: "update",
        args: [{ is_locked: true, synced_at: "2026-12-15T08:30:00.000Z" }],
      },
      { method: "in", args: ["expense_id", [EXPENSE_ID_2]] },
    ]);
  });
});

describe("settlementsService mutation coverage", () => {
  it("list applies UTC month bounds for valid cycleSlug and handles count fallback", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_SETTLEMENT], error: null, count: null },
    ]);
    const result = await settlementsService.list({
      groupId: GROUP_ID,
      cycleSlug: "2026-12",
      page: 2,
      pageSize: 5,
    });

    expect(result).toEqual({ settlements: [SAMPLE_SETTLEMENT], totalCount: 1 });
    expect(calls).toEqual([
      { method: "from", args: ["settlements"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["settled_at", { ascending: false }] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "gte", args: ["settled_at", "2026-12-01T00:00:00.000Z"] },
      { method: "lt", args: ["settled_at", "2027-01-01T00:00:00.000Z"] },
      { method: "range", args: [5, 9] },
    ]);
  });

  it("list skips date bounds when cycleSlug is missing or invalid", async () => {
    const calls = mockUserClient([
      { data: [SAMPLE_SETTLEMENT], error: null, count: 4 },
    ]);
    const result = await settlementsService.list({
      groupId: GROUP_ID,
      cycleSlug: "invalid-slug",
    });

    expect(result).toEqual({ settlements: [SAMPLE_SETTLEMENT], totalCount: 4 });
    expect(calls).toEqual([
      { method: "from", args: ["settlements"] },
      { method: "select", args: ["*", { count: "exact" }] },
      { method: "order", args: ["settled_at", { ascending: false }] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "range", args: [0, 19] },
    ]);
  });

  it("getById queries by settlementId with and without groupId", async () => {
    const callsNoGroup = mockUserClient([
      { data: SAMPLE_SETTLEMENT, error: null },
    ]);
    expect(await settlementsService.getById(SETTLEMENT_ID)).toEqual(
      SAMPLE_SETTLEMENT,
    );
    expect(callsNoGroup).toEqual([
      { method: "from", args: ["settlements"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", SETTLEMENT_ID] },
      { method: "single", args: [] },
    ]);

    const callsWithGroup = mockUserClient([
      { data: SAMPLE_SETTLEMENT, error: null },
    ]);
    expect(await settlementsService.getById(SETTLEMENT_ID, GROUP_ID)).toEqual(
      SAMPLE_SETTLEMENT,
    );
    expect(callsWithGroup).toEqual([
      { method: "from", args: ["settlements"] },
      { method: "select", args: ["*"] },
      { method: "eq", args: ["id", SETTLEMENT_ID] },
      { method: "eq", args: ["group_id", GROUP_ID] },
      { method: "single", args: [] },
    ]);
  });
});
