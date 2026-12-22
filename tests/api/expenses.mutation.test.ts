import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccessDeniedError, ValidationError } from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  COMMON_DEFAULT,
  EXPENSE_OWNERSHIP_FILTER,
  EXPENSE_SORT_BY,
  EXPENSE_STATUS_FILTER,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_METHOD,
  type Expense,
  type GroupMember,
  type User,
} from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getAdminClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

import { expensesController } from "@/controllers/expenses.controller";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
  count?: number | null;
}

type CallLog = Array<{ method: string; args: unknown[] }>;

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

function createWrappedMockClient(resultQueue: MockSupabaseResult[]) {
  const calls: CallLog = [];
  const nextResult = () =>
    resultQueue.length > 0
      ? (resultQueue.shift() as MockSupabaseResult)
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

const mockClientWith = (results: MockSupabaseResult[]) => {
  const wrapped = createWrappedMockClient(results);
  getClientMock.mockResolvedValue(wrapped.client);
  return wrapped.calls;
};

const GROUP_1 = "11111111-1111-4111-8111-111111111111";
const GROUP_2 = "11111111-1111-4111-8111-111111111112";
const USER_1 = "22222222-2222-4222-8222-222222222221";
const USER_2 = "22222222-2222-4222-8222-222222222222";
const USER_3 = "22222222-2222-4222-8222-222222222223";
const EXPENSE_1 = "33333333-3333-4333-8333-333333333331";
const EXPENSE_2 = "33333333-3333-4333-8333-333333333332";
const TS = "2026-12-05T10:00:00.000Z";

const MEMBER_1: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_1,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const MEMBER_2: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_2,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const MEMBER_3_FORMER: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_3,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.FORMER_MEMBER,
  share_percentage: 0,
  share_units: 1,
  joined_at: TS,
};

const SAMPLE_USER: User = {
  id: USER_1,
  full_name: "Alice Doe",
  email: "alice@example.com",
  phone_number: null,
  phone_verified: false,
  timezone: "UTC",
  base_currency: "USD",
  display_currency: "USD",
  personal_share_cap_cents: null,
  is_guest: false,
  guest_created_by: null,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_EXPENSE: Expense = {
  id: EXPENSE_1,
  group_id: GROUP_1,
  created_by: USER_1,
  paid_by: USER_1,
  description: "Groceries",
  category: "Food",
  expense_date: "2026-12-05",
  amount_cents: 4000,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: 2000 },
    { user_id: USER_2, share_cents: 2000 },
  ],
  receipt_url: null,
  is_locked: false,
  deleted_at: null,
  created_at: TS,
  updated_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_1);
});

describe("expensesController mutation coverage", () => {
  it("list validates filter bounds, trims groupId/category/searchQuery, and scopes ALL/omitted groupId to active memberships", async () => {
    await expect(
      expensesController.list({ category: "c".repeat(81) }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.list({ searchQuery: "s".repeat(201) }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(expensesController.list({ page: 0 })).rejects.toBeInstanceOf(
      ValidationError,
    );

    // Specific groupId, category, and searchQuery with leading/trailing spaces
    const groupCalls = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: [SAMPLE_EXPENSE], error: null, count: 1 },
      { data: [SAMPLE_USER], error: null },
    ]);
    const groupRes = await expensesController.list({
      groupId: `  ${GROUP_1}  `,
      cycleSlug: "2026-12",
      category: "  Food  ",
      searchQuery: "  coffee  ",
      ownership: EXPENSE_OWNERSHIP_FILTER.PAID_BY_ME,
      status: EXPENSE_STATUS_FILTER.PENDING,
      sortBy: EXPENSE_SORT_BY.AMOUNT_DESC,
      page: 1,
      pageSize: 20,
    });
    expect(groupRes.meta).toMatchObject({
      totalCount: 1,
      groupId: `  ${GROUP_1}  `,
      cycleSlug: "2026-12",
    });
    expect(groupRes.data[0]?.payer.fullName).toBe("Alice Doe");
    expect(
      groupCalls.some(
        (c) =>
          c.method === "eq" &&
          c.args[0] === "group_id" &&
          c.args[1] === GROUP_1,
      ),
    ).toBe(true);
    expect(
      groupCalls.some(
        (c) =>
          c.method === "eq" && c.args[0] === "category" && c.args[1] === "Food",
      ),
    ).toBe(true);
    expect(
      groupCalls.some(
        (c) =>
          (c.method === "ilike" || c.method === "or") &&
          String(c.args[c.method === "ilike" ? 1 : 0]).includes("%coffee%"),
      ),
    ).toBe(true);

    // ALL_GROUPS_VALUE passes activeGroupIds into expensesService.list before pagination
    const allCalls = mockClientWith([
      {
        data: [
          MEMBER_1,
          {
            ...MEMBER_1,
            group_id: GROUP_2,
            status: MEMBER_STATUS.FORMER_MEMBER,
          },
        ],
        error: null,
      },
      {
        data: [{ ...SAMPLE_EXPENSE, paid_by: USER_2 }],
        error: null,
        count: 1,
      },
      { data: [], error: null },
    ]);
    const allRes = await expensesController.list({
      groupId: ALL_GROUPS_VALUE,
    });
    expect(
      allCalls.some(
        (c) =>
          c.method === "in" &&
          c.args[0] === "group_id" &&
          Array.isArray(c.args[1]) &&
          (c.args[1] as string[]).length === 1 &&
          (c.args[1] as string[])[0] === GROUP_1,
      ),
    ).toBe(true);
    expect(allRes.data).toHaveLength(1);
    expect(allRes.data[0]?.groupId).toBe(GROUP_1);
    expect(allRes.data[0]?.payer.fullName).toBe("Unknown User");
    expect(allRes.meta?.totalCount).toBe(1);
    expect(allRes.meta?.cycleSlug).toBeUndefined();

    // No ACTIVE memberships short-circuits without querying expenses
    const emptyCalls = mockClientWith([
      {
        data: [
          {
            ...MEMBER_1,
            group_id: GROUP_2,
            status: MEMBER_STATUS.FORMER_MEMBER,
          },
        ],
        error: null,
      },
    ]);
    const emptyRes = await expensesController.list({
      groupId: ALL_GROUPS_VALUE,
    });
    expect(emptyRes.data).toEqual([]);
    expect(emptyRes.meta?.totalCount).toBe(0);
    expect(
      emptyCalls.some((c) => c.method === "from" && c.args[0] === "expenses"),
    ).toBe(false);

    // Omitted groupId (default rawInput = {})
    mockClientWith([
      { data: [MEMBER_1], error: null },
      { data: [SAMPLE_EXPENSE], error: null, count: 1 },
      { data: [SAMPLE_USER], error: null },
    ]);
    const defaultRes = await expensesController.list();
    expect(defaultRes.meta?.groupId).toBeUndefined();
    expect(defaultRes.data).toHaveLength(1);
  });

  it("create validates bounds (trimmed category, currency anchors, date trim, percentage/shares) and forwards defaults vs explicit args", async () => {
    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "   ",
        category: "Food",
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "d".repeat(501),
        category: "Food",
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "   ",
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "c".repeat(81),
        amountCents: 100,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "Food",
        amountCents: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "Food",
        amountCents: 100,
        currency: "123",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "Food",
        amountCents: 100,
        currency: "1USD",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "Food",
        amountCents: 100,
        currency: "USD1",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "Food",
        amountCents: 100,
        expenseDate: "not-a-date",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.create({
        groupId: GROUP_1,
        description: "Lunch",
        category: "Food",
        amountCents: 100,
        receiptUrl: "u".repeat(2049),
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Defaults (no currency, no expenseDate, no receiptUrl)
    const callsDefault = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: SAMPLE_EXPENSE, error: null },
      { data: [], error: null },
    ]);
    const resDefault = await expensesController.create({
      groupId: GROUP_1,
      description: "  Groceries  ",
      category: "  Food  ",
      amountCents: 4000,
    });
    expect(resDefault.data.payer.fullName).toBe("Unknown User");
    const rpcDefault = callsDefault.find(
      (c) => c.method === "rpc" && c.args[0] === "create_expense_atomic",
    )?.args[1] as Record<string, unknown>;
    expect(rpcDefault).toMatchObject({
      p_group_id: GROUP_1,
      p_actor_id: USER_1,
      p_paid_by: USER_1,
      p_description: "Groceries",
      p_category: "Food",
      p_amount_cents: 4000,
      p_currency: COMMON_DEFAULT.CURRENCY,
      p_split_method: SPLIT_METHOD.EQUAL,
      p_receipt_url: null,
    });
    expect(String(rpcDefault.p_expense_date)).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // Explicit values with padded currency, padded expenseDate, positive percentage & shares
    const callsExplicit = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      {
        data: {
          ...SAMPLE_EXPENSE,
          currency: "EUR",
          receipt_url: "https://example.com/r.png",
        },
        error: null,
      },
      { data: [SAMPLE_USER], error: null },
    ]);
    const resExplicit = await expensesController.create({
      groupId: GROUP_1,
      paidBy: USER_2,
      description: "Dinner",
      category: "Dining",
      amountCents: 3000,
      currency: "  eur  ",
      expenseDate: "  2026-12-06  ",
      splitMethod: SPLIT_METHOD.EXACT,
      splitBreakdown: [
        { userId: USER_1, shareCents: 1000, percentage: 33.33, shares: 1 },
        { userId: USER_2, shareCents: 2000, percentage: 66.67, shares: 2 },
      ],
      receiptUrl: "https://example.com/r.png",
    });
    expect(resExplicit.data.payer.fullName).toBe("Alice Doe");
    const rpcExplicit = callsExplicit.find(
      (c) => c.method === "rpc" && c.args[0] === "create_expense_atomic",
    );
    expect(rpcExplicit?.args[1]).toMatchObject({
      p_paid_by: USER_2,
      p_expense_date: "2026-12-06",
      p_currency: "EUR",
      p_split_method: SPLIT_METHOD.EXACT,
      p_receipt_url: "https://example.com/r.png",
    });
  });

  it("update validates trimmed fields/offset datetime, handles split resolution triggers, empty breakdown, and receiptUrl omission/clearing", async () => {
    await expect(
      expensesController.update({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        description: "   ",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.update({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        category: "   ",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expensesController.update({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        amountCents: 0,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // 1. Metadata-only edit (needsSplitResolution = false) + padded offset datetime + clear receiptUrl (null)
    const callsMeta = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: SAMPLE_EXPENSE, error: null },
      { data: [MEMBER_1, MEMBER_2, MEMBER_3_FORMER], error: null, count: 3 },
      { data: { ...SAMPLE_EXPENSE, description: "Updated" }, error: null },
      { data: [], error: null },
    ]);
    const resMeta = await expensesController.update({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      description: "  Updated  ",
      category: "  Supplies  ",
      expenseDate: "  2026-12-07T10:00:00+02:00  ",
      receiptUrl: null,
    });
    expect(resMeta.data.payer.fullName).toBe("Unknown User");
    const rpcMeta = callsMeta.find(
      (c) => c.method === "rpc" && c.args[0] === "update_expense_atomic",
    );
    expect(rpcMeta?.args[1]).toEqual({
      p_group_id: GROUP_1,
      p_expense_id: EXPENSE_1,
      p_actor_id: USER_1,
      p_paid_by: null,
      p_description: "Updated",
      p_category: "Supplies",
      p_expense_date: "2026-12-07T10:00:00+02:00",
      p_amount_cents: null,
      p_currency: null,
      p_split_method: null,
      p_split_breakdown: null,
      p_receipt_url: null,
      p_clear_receipt_url: true,
    });

    // 2. Amount change on EQUAL expense -> recomputes equal split over ACTIVE members + hydrates payer
    const callsEqual = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: SAMPLE_EXPENSE, error: null },
      { data: [MEMBER_1, MEMBER_2, MEMBER_3_FORMER], error: null, count: 3 },
      { data: { ...SAMPLE_EXPENSE, amount_cents: 5000 }, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    const resEqual = await expensesController.update({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      amountCents: 5000,
      receiptUrl: "https://example.com/new.png",
    });
    expect(resEqual.data.payer.fullName).toBe("Alice Doe");
    const rpcEqual = callsEqual.find(
      (c) => c.method === "rpc" && c.args[0] === "update_expense_atomic",
    )?.args[1] as {
      p_amount_cents: number;
      p_split_breakdown: Array<{ user_id: string; share_cents: number }>;
      p_receipt_url: string;
      p_clear_receipt_url: boolean;
    };
    expect(rpcEqual.p_amount_cents).toBe(5000);
    expect(rpcEqual.p_split_breakdown).toHaveLength(2);
    expect(
      rpcEqual.p_split_breakdown.reduce(
        (sum, item) => sum + item.share_cents,
        0,
      ),
    ).toBe(5000);
    expect(rpcEqual.p_receipt_url).toBe("https://example.com/new.png");
    expect(rpcEqual.p_clear_receipt_url).toBe(false);

    // 3. splitBreakdown ONLY (without amountCents/splitMethod/paidBy) + positive shares + omitted receiptUrl -> p_receipt_url === null
    const exactExpense: Expense = {
      ...SAMPLE_EXPENSE,
      split_method: SPLIT_METHOD.EXACT,
      split_breakdown: [
        { user_id: USER_1, share_cents: 1000 },
        { user_id: USER_2, share_cents: 3000 },
      ],
    };
    const callsBreakdownOnly = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: exactExpense, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: exactExpense, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    await expensesController.update({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      splitBreakdown: [
        { userId: USER_1, shareCents: 1500, shares: 1 },
        { userId: USER_2, shareCents: 2500, shares: 2 },
      ],
    });
    const rpcBreakdownOnly = callsBreakdownOnly.find(
      (c) => c.method === "rpc" && c.args[0] === "update_expense_atomic",
    )?.args[1] as {
      p_split_breakdown: Array<{ user_id: string; share_cents: number }>;
      p_receipt_url: unknown;
    };
    expect(rpcBreakdownOnly.p_split_breakdown).toEqual([
      { user_id: USER_1, share_cents: 1500, shares: 1 },
      { user_id: USER_2, share_cents: 2500, shares: 2 },
    ]);
    expect(rpcBreakdownOnly.p_receipt_url).toBeNull();

    // 4. splitMethod ONLY (changing EXACT -> EQUAL) triggers split resolution
    const callsMethodOnly = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: exactExpense, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: SAMPLE_EXPENSE, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    await expensesController.update({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      splitMethod: SPLIT_METHOD.EQUAL,
    });
    const rpcMethodOnly = callsMethodOnly.find(
      (c) => c.method === "rpc" && c.args[0] === "update_expense_atomic",
    )?.args[1] as {
      p_split_method: string;
      p_split_breakdown: Array<{ user_id: string; share_cents: number }>;
    };
    expect(rpcMethodOnly.p_split_method).toBe(SPLIT_METHOD.EQUAL);
    expect(rpcMethodOnly.p_split_breakdown).toHaveLength(2);
    expect(rpcMethodOnly.p_split_breakdown[0]?.share_cents).toBe(2000);

    // 5. Empty splitBreakdown: [] on EQUAL expense falls back to active-member equal split instead of empty array
    const callsEmptyBreakdown = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: SAMPLE_EXPENSE, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: SAMPLE_EXPENSE, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    await expensesController.update({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      splitBreakdown: [],
    });
    const rpcEmptyBreakdown = callsEmptyBreakdown.find(
      (c) => c.method === "rpc" && c.args[0] === "update_expense_atomic",
    )?.args[1] as {
      p_split_breakdown: Array<{ user_id: string; share_cents: number }>;
    };
    expect(rpcEmptyBreakdown.p_split_breakdown).toHaveLength(2);

    // 6. paidBy change on non-EQUAL expense uses existing.split_breakdown
    const callsPaidBy = mockClientWith([
      { data: MEMBER_1, error: null },
      { data: exactExpense, error: null },
      { data: [MEMBER_1, MEMBER_2], error: null, count: 2 },
      { data: { ...exactExpense, paid_by: USER_2 }, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    await expensesController.update({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      paidBy: USER_2,
    });
    const rpcPaidBy = callsPaidBy.find(
      (c) => c.method === "rpc" && c.args[0] === "update_expense_atomic",
    )?.args[1] as {
      p_paid_by: string;
      p_split_breakdown: Array<{ user_id: string; share_cents: number }>;
    };
    expect(rpcPaidBy.p_paid_by).toBe(USER_2);
    expect(rpcPaidBy.p_split_breakdown).toEqual([
      { user_id: USER_1, share_cents: 1000 },
      { user_id: USER_2, share_cents: 3000 },
    ]);
  });

  it("remove validates UUIDs, enforces active membership, and handles both present and null deleted_at", async () => {
    await expect(
      expensesController.remove({ groupId: "bad", expenseId: EXPENSE_1 }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      {
        data: { ...MEMBER_1, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    await expect(
      expensesController.remove({ groupId: GROUP_1, expenseId: EXPENSE_1 }),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    mockClientWith([
      { data: MEMBER_1, error: null },
      { data: { ...SAMPLE_EXPENSE, deleted_at: TS }, error: null },
    ]);
    const resWithTs = await expensesController.remove({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
    });
    expect(resWithTs.data).toEqual({
      expenseId: EXPENSE_1,
      deletedAt: TS,
    });

    mockClientWith([
      { data: MEMBER_1, error: null },
      { data: { ...SAMPLE_EXPENSE, deleted_at: null }, error: null },
    ]);
    const resNullTs = await expensesController.remove({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
    });
    expect(resNullTs.data.expenseId).toBe(EXPENSE_1);
    expect(Number.isNaN(Date.parse(resNullTs.data.deletedAt))).toBe(false);
  });
});
