import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DatabaseOperationError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { MEMBER_ROLE, MEMBER_STATUS, SPLIT_METHOD } from "@/types";

const {
  getClientMock,
  getUserIdMock,
  listGroupMembersMock,
  getGroupMemberMock,
  listGroupsMock,
  getGroupByIdMock,
} = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
  listGroupMembersMock: vi.fn(),
  getGroupMemberMock: vi.fn(),
  listGroupsMock: vi.fn(),
  getGroupByIdMock: vi.fn(),
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByGroup: listGroupMembersMock,
    getByGroupAndUser: getGroupMemberMock,
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    list: listGroupsMock,
    getById: getGroupByIdMock,
  },
}));

import { expenseAdjustmentsController } from "@/controllers/expense-adjustments.controller";
import { expenseRevisionsController } from "@/controllers/expense-revisions.controller";
import { expensesController } from "@/controllers/expenses.controller";
import { expenseAdjustmentsService } from "@/services/expense-adjustments.service";
import { expenseRevisionsService } from "@/services/expense-revisions.service";
import {
  computeEqualSplit,
  computeExactSplit,
  computePercentageSplit,
  computeSharesSplit,
} from "@/lib/expense-splits";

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
const ADJUSTMENT_ID = "77777777-7777-4777-8777-777777777777";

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
      computeExactSplit({
        amountCents: 1000,
        participants: [
          { userId: USER_1_ID, shareCents: 500 },
          { userId: USER_2_ID, shareCents: 400 },
        ],
      }),
    ).toThrow(ValidationDomainError);
  });
});

describe("expensesService & expensesController DB pagination and soft-delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1_ID);
    getGroupMemberMock.mockResolvedValue({
      group_id: GROUP_ID,
      user_id: USER_1_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: "2026-12-01T00:00:00Z",
    });
    listGroupsMock.mockResolvedValue({
      groups: [
        {
          id: GROUP_ID,
          name: "Apartment",
          base_currency: "USD",
        },
      ],
      cycleSlug: "2026-12",
    });
    listGroupMembersMock.mockResolvedValue({
      members: [
        { user_id: USER_1_ID, status: MEMBER_STATUS.ACTIVE },
        { user_id: USER_2_ID, status: MEMBER_STATUS.ACTIVE },
      ],
    });
  });

  it("queries expenses with DB-level .range(from, to) and hydrates UserResource", async () => {
    const expenseRow = {
      id: EXPENSE_ID,
      group_id: GROUP_ID,
      created_by: USER_1_ID,
      paid_by: USER_1_ID,
      description: "Groceries",
      category: "Groceries",
      expense_date: "2026-12-01",
      amount_cents: 2500,
      currency: "USD",
      split_method: SPLIT_METHOD.EQUAL,
      split_breakdown: [
        { user_id: USER_1_ID, share_cents: 1250 },
        { user_id: USER_2_ID, share_cents: 1250 },
      ],
      receipt_url: null,
      is_locked: false,
      deleted_at: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const userRow = {
      id: USER_1_ID,
      full_name: "Alice",
      email: "alice@example.com",
      phone_number: null,
      phone_verified: false,
      timezone: "UTC",
      base_currency: "USD",
      display_currency: "USD",
      personal_share_cap_cents: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const { client, calls } = createWrappedMockClient([
      { data: [expenseRow], error: null, count: 42 },
      { data: [userRow], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const result = await expensesController.list({
      groupId: GROUP_ID,
      page: 2,
      pageSize: 10,
    });

    expect(calls).toContainEqual({ method: "range", args: [10, 19] });
    expect(result.data).toHaveLength(1);
    expect(result.data[0].payer.fullName).toBe("Alice");
    expect(result.meta?.pagination).toEqual({
      page: 2,
      pageSize: 10,
      totalItems: 42,
      totalPages: 5,
      hasNextPage: true,
      hasPreviousPage: true,
    });
  });

  it("propagates RecordNotFoundError when expensesService.list finds no rows and re-throws unexpected errors", async () => {
    const emptyMock = createWrappedMockClient([{ data: [], error: null, count: 0 }]);
    getClientMock.mockResolvedValueOnce(emptyMock.client);

    await expect(expensesController.list({ groupId: GROUP_ID })).rejects.toThrow(
      RecordNotFoundError,
    );

    const errorMock = createWrappedMockClient([
      { data: null, error: { code: "57014", message: "statement timeout" } },
    ]);
    getClientMock.mockResolvedValueOnce(errorMock.client);

    await expect(expensesController.list({ groupId: GROUP_ID })).rejects.toThrow(
      DatabaseOperationError,
    );
  });

  it("soft-deletes an expense via transactionsService.deleteExpenseAtomic", async () => {
    const deletedRow = {
      id: EXPENSE_ID,
      group_id: GROUP_ID,
      deleted_at: "2026-12-08T00:00:00Z",
    };
    const { client, calls } = createWrappedMockClient([
      { data: deletedRow, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await expensesController.remove({
      groupId: GROUP_ID,
      expenseId: EXPENSE_ID,
    });

    expect(calls).toContainEqual({
      method: "rpc",
      args: [
        "delete_expense_atomic",
        { p_group_id: GROUP_ID, p_expense_id: EXPENSE_ID, p_actor_id: USER_1_ID },
      ],
    });
    expect(res.data).toEqual({
      expenseId: EXPENSE_ID,
      deletedAt: "2026-12-08T00:00:00Z",
    });
  });
});

describe("expenseRevisionsService & expenseRevisionsController.list", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1_ID);
    getGroupMemberMock.mockResolvedValue({
      group_id: GROUP_ID,
      user_id: USER_1_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: "2026-12-01T00:00:00Z",
    });
  });

  it("lists revisions and fetches latest revision with is_latest = true", async () => {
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

    const userRow = {
      id: USER_1_ID,
      full_name: "Alice",
      email: "alice@example.com",
      phone_number: null,
      phone_verified: false,
      timezone: "UTC",
      base_currency: "USD",
      display_currency: "USD",
      personal_share_cap_cents: null,
      created_at: "2026-12-01T00:00:00Z",
      updated_at: "2026-12-01T00:00:00Z",
    };

    const expenseRow = {
      id: EXPENSE_ID,
      group_id: GROUP_ID,
    };

    const { client, calls } = createWrappedMockClient([
      { data: revisionRow, error: null },
      { data: expenseRow, error: null },
      { data: [revisionRow], error: null },
      { data: [userRow], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const latest = await expenseRevisionsService.getLatestByExpense(EXPENSE_ID);
    expect(latest.is_latest).toBe(true);
    expect(calls).toContainEqual({ method: "eq", args: ["is_latest", true] });

    const res = await expenseRevisionsController.list({ expenseId: EXPENSE_ID });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].isLatest).toBe(true);
    expect(res.data[0].updatedByUser.fullName).toBe("Alice");
    expect(res.data[0].newSnapshot.amountCents).toBe(1500);
  });

  it("throws RecordNotFoundError when no latest revision exists", async () => {
    const { client } = createWrappedMockClient([{ data: null, error: null }]);
    getClientMock.mockResolvedValue(client);

    await expect(
      expenseRevisionsService.getLatestByExpense(EXPENSE_ID),
    ).rejects.toThrow(RecordNotFoundError);
  });
});

describe("expenseAdjustmentsService & expenseAdjustmentsController", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1_ID);
    getGroupMemberMock.mockResolvedValue({
      group_id: GROUP_ID,
      user_id: USER_1_ID,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: "2026-12-01T00:00:00Z",
    });
    listGroupMembersMock.mockResolvedValue({
      members: [
        { user_id: USER_1_ID, status: MEMBER_STATUS.ACTIVE },
        { user_id: USER_2_ID, status: MEMBER_STATUS.ACTIVE },
      ],
    });
  });

  it("lists adjustments for a group and hydrates payer UserResource", async () => {
    const adjRow = {
      id: ADJUSTMENT_ID,
      group_id: GROUP_ID,
      expense_id: EXPENSE_ID,
      created_by: USER_1_ID,
      paid_by: USER_2_ID,
      reason: "Post-lock tip refund",
      delta_cents: -500,
      currency: "USD",
      split_method: SPLIT_METHOD.EQUAL,
      split_breakdown: [
        { user_id: USER_1_ID, share_cents: -250 },
        { user_id: USER_2_ID, share_cents: -250 },
      ],
      adjusted_at: "2026-12-05T00:00:00Z",
    };

    const { client } = createWrappedMockClient([
      { data: [adjRow], error: null },
      { data: [], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await expenseAdjustmentsController.list({ groupId: GROUP_ID });
    expect(res.data).toHaveLength(1);
    expect(res.data[0].deltaCents).toBe(-500);
    expect(res.data[0].payer.fullName).toBe("Unknown User");
  });

  it("creates post-lock adjustment atomically via create_expense_adjustment_atomic", async () => {
    const targetExpense = {
      id: EXPENSE_ID,
      group_id: GROUP_ID,
      currency: "USD",
      is_locked: true,
    };
    const createdAdj = {
      id: ADJUSTMENT_ID,
      group_id: GROUP_ID,
      expense_id: EXPENSE_ID,
      created_by: USER_1_ID,
      paid_by: USER_1_ID,
      reason: "Duplicate charge credit",
      delta_cents: -301,
      currency: "USD",
      split_method: SPLIT_METHOD.EQUAL,
      split_breakdown: [
        { user_id: USER_1_ID, share_cents: -151, percentage: 50 },
        { user_id: USER_2_ID, share_cents: -150, percentage: 50 },
      ],
      adjusted_at: "2026-12-08T00:00:00Z",
    };

    const { client, calls } = createWrappedMockClient([
      { data: targetExpense, error: null },
      { data: createdAdj, error: null },
      { data: [], error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const res = await expenseAdjustmentsController.create({
      groupId: GROUP_ID,
      expenseId: EXPENSE_ID,
      reason: "Duplicate charge credit",
      deltaCents: -301,
    });

    expect(calls).toContainEqual({
      method: "rpc",
      args: [
        "create_expense_adjustment_atomic",
        expect.objectContaining({
          p_group_id: GROUP_ID,
          p_expense_id: EXPENSE_ID,
          p_delta_cents: -301,
          p_currency: "USD",
        }),
      ],
    });
    expect(res.data.id).toBe(ADJUSTMENT_ID);
    expect(res.data.deltaCents).toBe(-301);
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
