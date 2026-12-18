import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  ValidationError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  EXPENSE_REPORT_ERROR_CODES,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_METHOD,
  type ExpenseAdjustment,
  type ExpenseReport,
  type ExpenseRevision,
  type GroupMember,
  type User,
} from "@/types";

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

import { expenseAdjustmentsController } from "@/controllers/expense-adjustments.controller";
import { expenseReportsController } from "@/controllers/expense-reports.controller";
import { expenseRevisionsController } from "@/controllers/expense-revisions.controller";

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
const EXPENSE_1 = "33333333-3333-4333-8333-333333333331";
const ADJ_1 = "44444444-4444-4444-8444-444444444441";
const REV_1 = "55555555-5555-4555-8555-555555555551";
const TS = "2026-12-08T10:00:00.000Z";

const MEMBER_ACTIVE: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_1,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const MEMBER_2_ACTIVE: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_2,
  role: MEMBER_ROLE.MEMBER,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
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

const SAMPLE_REPORT_1: ExpenseReport = {
  expense_id: EXPENSE_1,
  group_id: GROUP_1,
  cycle_slug: "2026-12",
  expense_date: "2026-12-05T10:00:00Z",
  description: "Groceries",
  category: "Food",
  paid_by: USER_1,
  amount_cents: 4500,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  is_locked: false,
  synced_at: TS,
};

const SAMPLE_REPORT_2: ExpenseReport = {
  ...SAMPLE_REPORT_1,
  expense_id: "33333333-3333-4333-8333-333333333332",
  group_id: GROUP_2,
  paid_by: USER_2,
};

const SAMPLE_ADJUSTMENT: ExpenseAdjustment = {
  id: ADJ_1,
  group_id: GROUP_1,
  expense_id: EXPENSE_1,
  created_by: USER_1,
  paid_by: USER_1,
  reason: "Tax refund",
  delta_cents: -500,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: -250 },
    { user_id: USER_2, share_cents: -250 },
  ],
  adjusted_at: TS,
};

beforeEach(() => {
  vi.clearAllMocks();
  getUserIdMock.mockResolvedValue(USER_1);
});

describe("expenseReportsController mutation coverage", () => {
  it("validates cycleSlug regex anchors, category min length, paidBy uuid, and limit bounds", async () => {
    await expect(
      expenseReportsController.list({ cycleSlug: "2026-13" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ cycleSlug: "2026-00" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ cycleSlug: "x2026-12" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ cycleSlug: "2026-12x" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ category: "" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ paidBy: "not-a-uuid" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ limit: 0 }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseReportsController.list({ limit: 5001 }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("maps RecordNotFoundError to AccessDeniedError with ACTIVE_GROUP_MEMBERSHIP_REQUIRED and rethrows DB errors", async () => {
    mockClientWith([
      { data: null, error: { code: "PGRST116", message: "No rows" } },
    ]);
    try {
      await expenseReportsController.list({ groupId: GROUP_1 });
      expect.fail("Expected AccessDeniedError");
    } catch (err) {
      expect(err).toBeInstanceOf(AccessDeniedError);
      expect((err as AccessDeniedError).details?.code).toBe(
        EXPENSE_REPORT_ERROR_CODES.ACTIVE_GROUP_MEMBERSHIP_REQUIRED,
      );
    }

    mockClientWith([
      { data: null, error: { code: "42P01", message: "missing table" } },
    ]);
    await expect(
      expenseReportsController.list({ groupId: GROUP_1 }),
    ).rejects.toBeInstanceOf(DatabaseOperationError);
  });

  it("rejects cross-user paidBy when groupId is omitted, short-circuits empty reports, includes cycleSlug meta, and filters cross-group reports", async () => {
    try {
      await expenseReportsController.list({ paidBy: USER_2 });
      expect.fail("Expected AccessDeniedError");
    } catch (err) {
      expect(err).toBeInstanceOf(AccessDeniedError);
      expect((err as AccessDeniedError).details?.code).toBe(
        EXPENSE_REPORT_ERROR_CODES.FORBIDDEN,
      );
    }

    // Specific groupId + cycleSlug populates both meta fields
    mockClientWith([
      { data: MEMBER_ACTIVE, error: null },
      { data: [SAMPLE_REPORT_1], error: null, count: 1 },
      { data: [SAMPLE_USER], error: null },
    ]);
    const groupCycleRes = await expenseReportsController.list({
      groupId: GROUP_1,
      cycleSlug: "2026-12",
    });
    expect(groupCycleRes.meta).toMatchObject({
      groupId: GROUP_1,
      cycleSlug: "2026-12",
      totalCount: 1,
    });

    mockClientWith([
      { data: [SAMPLE_REPORT_1], error: null, count: 1 },
      { data: [MEMBER_ACTIVE], error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    const selfPaidRes = await expenseReportsController.list({
      paidBy: USER_1,
      limit: 5000,
    });
    expect(selfPaidRes.data).toHaveLength(1);
    expect(selfPaidRes.meta).toMatchObject({
      totalCount: 1,
      truncated: false,
      limit: 5000,
    });
    expect(selfPaidRes.meta?.groupId).toBeUndefined();
    expect(selfPaidRes.meta?.cycleSlug).toBeUndefined();

    mockClientWith([
      { data: [SAMPLE_REPORT_1, SAMPLE_REPORT_2], error: null, count: 2 },
      {
        data: [
          MEMBER_ACTIVE,
          {
            ...MEMBER_ACTIVE,
            group_id: GROUP_2,
            status: MEMBER_STATUS.FORMER_MEMBER,
          },
        ],
        error: null,
      },
      { data: [], error: null },
    ]);

    const scopedRes = await expenseReportsController.list();
    expect(scopedRes.data).toHaveLength(1);
    expect(scopedRes.data[0]?.groupId).toBe(GROUP_1);
    expect(scopedRes.data[0]?.payer.id).toBe(USER_1);
    expect(scopedRes.data[0]?.payer.fullName).toBe("Unknown User");
    expect(scopedRes.meta?.totalCount).toBe(1);
  });
});

describe("expenseRevisionsController mutation coverage", () => {
  it("validates groupId and expenseId UUIDs and rejects inactive members", async () => {
    await expect(
      expenseRevisionsController.list({
        groupId: "bad",
        expenseId: EXPENSE_1,
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseRevisionsController.list({
        groupId: GROUP_1,
        expenseId: "bad",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      {
        data: { ...MEMBER_ACTIVE, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    await expect(
      expenseRevisionsController.list({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
      }),
    ).rejects.toBeInstanceOf(AccessDeniedError);
  });

  it("resolves camelCase, legacy snake_case, and non-object/array snapshots with hydrated and fallback users", async () => {
    const revCamelAndSnake: ExpenseRevision = {
      id: REV_1,
      expense_id: EXPENSE_1,
      updated_by: USER_1,
      old_snapshot: {
        description: "Old Dinner",
        category: "Dining",
        amountCents: 2500,
        currency: "USD",
        expenseDate: "2026-12-01",
        splitMethod: SPLIT_METHOD.PERCENTAGE,
        paidBy: USER_1,
      },
      new_snapshot: {
        description: "New Dinner",
        category: "Food",
        amount_cents: 3200,
        currency: "EUR",
        expense_date: "2026-12-02",
        split_method: SPLIT_METHOD.EXACT,
        paid_by: USER_2,
      },
      is_latest: true,
      created_at: TS,
    };

    const revMalformed: ExpenseRevision = {
      id: "55555555-5555-4555-8555-555555555552",
      expense_id: EXPENSE_1,
      updated_by: USER_2,
      old_snapshot: ["not", "an", "object"] as unknown as Record<
        string,
        unknown
      >,
      new_snapshot: null as unknown as Record<string, unknown>,
      is_latest: true,
      created_at: TS,
    };

    mockClientWith([
      { data: MEMBER_ACTIVE, error: null },
      { data: [revCamelAndSnake, revMalformed], error: null },
      { data: [SAMPLE_USER], error: null },
    ]);

    const res = await expenseRevisionsController.list({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
    });
    expect(res.meta?.totalCount).toBe(2);
    expect(res.data).toHaveLength(2);
    expect(res.data[0]?.updatedByUser.fullName).toBe("Alice Doe");
    expect(res.data[0]?.oldSnapshot).toEqual({
      description: "Old Dinner",
      category: "Dining",
      amountCents: 2500,
      currency: "USD",
      expenseDate: "2026-12-01",
      splitMethod: SPLIT_METHOD.PERCENTAGE,
      paidBy: USER_1,
    });
    expect(res.data[0]?.newSnapshot).toEqual({
      description: "New Dinner",
      category: "Food",
      amountCents: 3200,
      currency: "EUR",
      expenseDate: "2026-12-02",
      splitMethod: SPLIT_METHOD.EXACT,
      paidBy: USER_2,
    });

    expect(res.data[1]?.updatedByUser.id).toBe(USER_2);
    expect(res.data[1]?.updatedByUser.fullName).toBe("Unknown User");
    expect(res.data[1]?.oldSnapshot).toEqual({
      description: "",
      category: "",
      amountCents: 0,
      currency: "",
      expenseDate: "",
      splitMethod: SPLIT_METHOD.EQUAL,
      paidBy: "",
    });
    expect(res.data[1]?.newSnapshot).toEqual({
      description: "",
      category: "",
      amountCents: 0,
      currency: "",
      expenseDate: "",
      splitMethod: SPLIT_METHOD.EQUAL,
      paidBy: "",
    });
  });
});

describe("expenseAdjustmentsController mutation coverage", () => {
  it("lists adjustments with optional expenseId filter, hydrated payer, and fallback payer", async () => {
    await expect(
      expenseAdjustmentsController.list({ groupId: "bad" }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.list({
        groupId: GROUP_1,
        expenseId: "bad",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    mockClientWith([
      {
        data: { ...MEMBER_ACTIVE, status: MEMBER_STATUS.FORMER_MEMBER },
        error: null,
      },
    ]);
    await expect(
      expenseAdjustmentsController.list({ groupId: GROUP_1 }),
    ).rejects.toBeInstanceOf(AccessDeniedError);

    const calls = mockClientWith([
      { data: MEMBER_ACTIVE, error: null },
      {
        data: [
          SAMPLE_ADJUSTMENT,
          {
            ...SAMPLE_ADJUSTMENT,
            id: "44444444-4444-4444-8444-444444444442",
            paid_by: USER_2,
          },
        ],
        error: null,
      },
      { data: [SAMPLE_USER], error: null },
    ]);

    const res = await expenseAdjustmentsController.list({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
    });
    expect(res.meta).toEqual({ groupId: GROUP_1, totalCount: 2 });
    expect(res.data[0]?.payer.fullName).toBe("Alice Doe");
    expect(res.data[1]?.payer.fullName).toBe("Unknown User");
    expect(
      calls.some(
        (c) =>
          c.method === "eq" &&
          c.args[0] === "expense_id" &&
          c.args[1] === EXPENSE_1,
      ),
    ).toBe(true);
  });

  it("validates create bounds (non-zero deltaCents, currency trim & anchors, reason length, splitBreakdown) and hydrates payer", async () => {
    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "Zero delta",
        deltaCents: 0,
        currency: "USD",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "   ",
        deltaCents: -100,
        currency: "USD",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "r".repeat(501),
        deltaCents: -100,
        currency: "USD",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "Bad currency",
        deltaCents: -100,
        currency: "US1",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "Leading char currency",
        deltaCents: -100,
        currency: "1USD",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "Trailing char currency",
        deltaCents: -100,
        currency: "USD1",
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    await expect(
      expenseAdjustmentsController.create({
        groupId: GROUP_1,
        expenseId: EXPENSE_1,
        reason: "Bad split pct",
        deltaCents: -100,
        currency: "USD",
        splitBreakdown: [{ userId: USER_1, shareCents: -100, percentage: 101 }],
      }),
    ).rejects.toBeInstanceOf(ValidationError);

    // Fallback payer + positive percentage & shares + padded currency
    const calls = mockClientWith([
      { data: MEMBER_ACTIVE, error: null },
      { data: [MEMBER_ACTIVE, MEMBER_2_ACTIVE], error: null, count: 2 },
      { data: { ...SAMPLE_ADJUSTMENT, paid_by: USER_2 }, error: null },
      { data: [], error: null },
    ]);

    const res = await expenseAdjustmentsController.create({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      paidBy: USER_2,
      reason: "  Tax refund  ",
      deltaCents: -500,
      currency: "  usd  ",
      splitMethod: SPLIT_METHOD.EXACT,
      splitBreakdown: [
        { userId: USER_1, shareCents: -250, percentage: 50, shares: 1 },
        { userId: USER_2, shareCents: -250, percentage: 50, shares: 2 },
      ],
    });

    expect(res.data.id).toBe(ADJ_1);
    expect(res.data.payer.id).toBe(USER_2);
    expect(res.data.payer.fullName).toBe("Unknown User");
    const rpcCall = calls.find(
      (c) =>
        c.method === "rpc" && c.args[0] === "create_expense_adjustment_atomic",
    );
    expect(rpcCall?.args[1]).toMatchObject({
      p_group_id: GROUP_1,
      p_expense_id: EXPENSE_1,
      p_actor_id: USER_1,
      p_paid_by: USER_2,
      p_reason: "Tax refund",
      p_delta_cents: -500,
      p_currency: "USD",
      p_split_method: SPLIT_METHOD.EXACT,
    });

    // Hydrated payer proves [adjustment.paid_by] is passed to usersService.listByIds
    mockClientWith([
      { data: MEMBER_ACTIVE, error: null },
      { data: [MEMBER_ACTIVE, MEMBER_2_ACTIVE], error: null, count: 2 },
      { data: SAMPLE_ADJUSTMENT, error: null },
      { data: [SAMPLE_USER], error: null },
    ]);
    const hydrated = await expenseAdjustmentsController.create({
      groupId: GROUP_1,
      expenseId: EXPENSE_1,
      reason: "Rebate",
      deltaCents: -500,
      currency: "USD",
    });
    expect(hydrated.data.payer.fullName).toBe("Alice Doe");
  });
});
