import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  DatabaseOperationError,
  DomainConflictError,
  DuplicateRecordError,
  RecordNotFoundError,
  ValidationError,
} from "@/lib/errors";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { MEMBER_ROLE, MEMBER_STATUS } from "@/types";

const { getClientMock, getAdminClientMock, getUserIdMock } = vi.hoisted(
  () => ({
    getClientMock: vi.fn(),
    getAdminClientMock: vi.fn(),
    getUserIdMock: vi.fn(),
  }),
);

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getClient: getClientMock,
    getAdminClient: getAdminClientMock,
    getUserId: getUserIdMock,
  },
}));

import { groupBalancesController } from "@/controllers/group-balances.controller";
import { groupCycleSummariesController } from "@/controllers/group-cycle-summaries.controller";
import { groupDebtsController } from "@/controllers/group-debts.controller";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";

interface MockSupabaseResult {
  data: unknown;
  error: { code?: string; message?: string; details?: string; hint?: string } | null;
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
    "upsert",
    "delete",
    "eq",
    "neq",
    "in",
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
    rawClient,
    builder,
    calls,
  };
}

const GROUP_ID = "11111111-1111-4111-8111-111111111111";
const USER_1_ID = "22222222-2222-4222-8222-222222222222";
const USER_2_ID = "33333333-3333-4333-8333-333333333333";
const EXPENSE_ID = "44444444-4444-4444-8444-444444444444";
const SETTLEMENT_ID = "55555555-5555-4555-8555-555555555555";
const HANDLE_ID = "66666666-6666-4666-8666-666666666666";

describe("usersService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("gets a single user by id", async () => {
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
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    const { client, calls } = createWrappedMockClient([
      { data: userRow, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const result = await usersService.getById(USER_1_ID);

    expect(result).toEqual(userRow);
    expect(calls).toContainEqual({ method: "from", args: ["users"] });
    expect(calls).toContainEqual({ method: "eq", args: ["id", USER_1_ID] });
  });

  it("batches listByIds with deduplicated IDs in a single .in() query", async () => {
    const users = [
      {
        id: USER_1_ID,
        full_name: "Alice",
        email: "alice@example.com",
        phone_number: null,
        phone_verified: false,
        timezone: "UTC",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
      {
        id: USER_2_ID,
        full_name: "Bob",
        email: "bob@example.com",
        phone_number: null,
        phone_verified: false,
        timezone: "UTC",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
      },
    ];
    const { client, rawClient, calls } = createWrappedMockClient([
      { data: users, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const result = await usersService.listByIds([
      USER_1_ID,
      USER_2_ID,
      USER_1_ID,
    ]);

    expect(result).toHaveLength(2);
    expect(rawClient.from).toHaveBeenCalledTimes(1);
    expect(calls).toContainEqual({
      method: "in",
      args: ["id", [USER_1_ID, USER_2_ID]],
    });
  });

  it("updates user profile and returns the updated row", async () => {
    const updatedUser = {
      id: USER_1_ID,
      full_name: "Alice Updated",
      email: "alice@example.com",
      phone_number: null,
      phone_verified: false,
      timezone: "America/New_York",
      base_currency: "USD",
      display_currency: "EUR",
      personal_share_cap_cents: 50000,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-02T00:00:00Z",
    };
    const { client, calls } = createWrappedMockClient([
      { data: updatedUser, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    const result = await usersService.updateProfile(USER_1_ID, {
      fullName: "Alice Updated",
      timezone: "America/New_York",
      displayCurrency: "EUR",
      personalShareCapCents: 50000,
    });

    expect(result.full_name).toBe("Alice Updated");
    expect(calls.some((c) => c.method === "update")).toBe(true);
  });
});

describe("transactionsService", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1_ID);
  });

  it("wraps all expense and settlement atomic RPCs", async () => {
    const expenseRow = { id: EXPENSE_ID, group_id: GROUP_ID, amount_cents: 2500 };
    const adjustmentRow = { id: "adj-1", group_id: GROUP_ID, delta_cents: 500 };
    const settlementRow = { id: SETTLEMENT_ID, group_id: GROUP_ID, amount_cents: 1200 };

    const { client, rawClient } = createWrappedMockClient([
      { data: expenseRow, error: null },
      { data: expenseRow, error: null },
      { data: expenseRow, error: null },
      { data: adjustmentRow, error: null },
      { data: settlementRow, error: null },
      { data: settlementRow, error: null },
      { data: settlementRow, error: null },
    ]);
    getClientMock.mockResolvedValue(client);

    await expect(
      transactionsService.createExpenseAtomic({
        p_group_id: GROUP_ID,
        p_actor_id: USER_1_ID,
        p_paid_by: USER_1_ID,
        p_description: "Dinner",
        p_category: "Dining & Social",
        p_expense_date: "2026-01-10",
        p_amount_cents: 2500,
        p_currency: "USD",
        p_split_method: "EQUAL",
        p_split_breakdown: [],
      }),
    ).resolves.toEqual(expenseRow);

    await expect(
      transactionsService.updateExpenseAtomic({
        p_group_id: GROUP_ID,
        p_expense_id: EXPENSE_ID,
        p_actor_id: USER_1_ID,
        p_description: "Updated Dinner",
      }),
    ).resolves.toEqual(expenseRow);

    await expect(
      transactionsService.deleteExpenseAtomic({
        p_group_id: GROUP_ID,
        p_expense_id: EXPENSE_ID,
        p_actor_id: USER_1_ID,
      }),
    ).resolves.toEqual(expenseRow);

    await expect(
      transactionsService.createExpenseAdjustmentAtomic({
        p_group_id: GROUP_ID,
        p_expense_id: EXPENSE_ID,
        p_actor_id: USER_1_ID,
        p_paid_by: USER_1_ID,
        p_reason: "Tip",
        p_delta_cents: 500,
        p_currency: "USD",
        p_split_method: "EQUAL",
        p_split_breakdown: [],
      }),
    ).resolves.toEqual(adjustmentRow);

    await expect(
      transactionsService.createSettlementAtomic({
        p_group_id: GROUP_ID,
        p_actor_id: USER_1_ID,
        p_payer_id: USER_2_ID,
        p_recipient_id: USER_1_ID,
        p_amount_cents: 1200,
        p_currency: "USD",
      }),
    ).resolves.toEqual(settlementRow);

    await expect(
      transactionsService.confirmSettlementAtomic({
        p_group_id: GROUP_ID,
        p_settlement_id: SETTLEMENT_ID,
        p_actor_id: USER_1_ID,
      }),
    ).resolves.toEqual(settlementRow);

    await expect(
      transactionsService.deleteSettlementAtomic({
        p_group_id: GROUP_ID,
        p_settlement_id: SETTLEMENT_ID,
        p_actor_id: USER_1_ID,
      }),
    ).resolves.toEqual(settlementRow);

    expect(rawClient.rpc).toHaveBeenCalledTimes(7);
  });

  it("wraps closeBillingCycleAtomic, createGroupWithAdmin, setDefaultSettlementHandle, and deleteAccountAtomic", async () => {
    const { client, rawClient } = createWrappedMockClient([
      {
        data: {
          billing_cycle_id: "cycle-1",
          auto_settlements_created: 2,
          locked_expense_count: 5,
        },
        error: null,
      },
      {
        data: {
          group_id: GROUP_ID,
          slug: "trip-2026",
        },
        error: null,
      },
      {
        data: {
          handle_id: HANDLE_ID,
        },
        error: null,
      },
      {
        data: { deleted: true },
        error: null,
      },
    ]);
    getClientMock.mockResolvedValue(client);

    await expect(
      transactionsService.closeBillingCycleAtomic({
        groupId: GROUP_ID,
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
      }),
    ).resolves.toEqual({
      billingCycleId: "cycle-1",
      autoSettlementsCreated: 2,
      lockedExpenseCount: 5,
    });

    await expect(
      transactionsService.createGroupWithAdmin({
        name: "Trip 2026",
        slug: "trip-2026",
        groupType: "TRIP",
        category: "TRIP",
        baseCurrency: "USD",
        splitMode: "EQUAL",
        billingCycleAnchorDay: 1,
      }),
    ).resolves.toEqual({
      groupId: GROUP_ID,
      slug: "trip-2026",
    });

    await expect(
      transactionsService.setDefaultSettlementHandle({
        handleId: HANDLE_ID,
      }),
    ).resolves.toEqual({
      handleId: HANDLE_ID,
    });

    await expect(transactionsService.deleteAccountAtomic()).resolves.toEqual({
      deleted: true,
    });

    expect(rawClient.rpc).toHaveBeenCalledTimes(4);
  });

  it("propagates SQLSTATE domain errors from wrapped RPC calls", async () => {
    const { client } = createWrappedMockClient([
      { data: null, error: { code: "P0001", message: "Cycle already closed" } },
      { data: null, error: { code: "23505", message: "Duplicate slug" } },
      { data: null, error: { code: "P0002", message: "Handle not found" } },
      { data: null, error: { code: "42501", message: "Forbidden" } },
    ]);
    getClientMock.mockResolvedValue(client);

    await expect(
      transactionsService.closeBillingCycleAtomic({
        groupId: GROUP_ID,
        periodStart: "2026-01-01",
        periodEnd: "2026-01-31",
      }),
    ).rejects.toThrow(DomainConflictError);

    await expect(
      transactionsService.createGroupWithAdmin({
        name: "Trip",
        slug: "trip",
        groupType: "TRIP",
        category: "TRIP",
        baseCurrency: "USD",
        splitMode: "EQUAL",
        billingCycleAnchorDay: 1,
      }),
    ).rejects.toThrow(DuplicateRecordError);

    await expect(
      transactionsService.setDefaultSettlementHandle({ handleId: HANDLE_ID }),
    ).rejects.toThrow(RecordNotFoundError);

    await expect(
      transactionsService.deleteExpenseAtomic({
        p_group_id: GROUP_ID,
        p_expense_id: EXPENSE_ID,
      }),
    ).rejects.toThrow(AccessDeniedError);
  });

  it("claimReportOutboxBatch returns [] on empty outbox and rethrows other errors", async () => {
    const { client } = createWrappedMockClient([
      { data: [], error: null },
      { data: null, error: { code: "XX000", message: "Connection failed" } },
    ]);
    getAdminClientMock.mockResolvedValue(client);

    await expect(
      transactionsService.claimReportOutboxBatch({ p_batch_size: 10 }),
    ).resolves.toEqual([]);

    await expect(
      transactionsService.claimReportOutboxBatch({ p_batch_size: 10 }),
    ).rejects.toThrow(DatabaseOperationError);
  });
});

const ACTIVE_MEMBER = {
  group_id: GROUP_ID,
  user_id: USER_1_ID,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: "2026-01-01T00:00:00Z",
};

describe("write-time read-model controllers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1_ID);
  });

  describe("groupBalancesController", () => {
    it("validates query params inline with Zod", async () => {
      await expect(groupBalancesController.list({})).rejects.toThrow(
        ValidationError,
      );
      await expect(
        groupBalancesController.list({ groupId: "not-a-uuid" }),
      ).rejects.toThrow(ValidationError);
    });

    it("propagates RecordNotFoundError and propagates other errors", async () => {
      const { client } = createWrappedMockClient([
        { data: ACTIVE_MEMBER, error: null },
        { data: [], error: null },
        { data: ACTIVE_MEMBER, error: null },
        { data: null, error: { code: "42501", message: "Forbidden" } },
      ]);
      getClientMock.mockResolvedValue(client);

      await expect(
        groupBalancesController.list({ groupId: GROUP_ID }),
      ).rejects.toThrow(RecordNotFoundError);

      await expect(
        groupBalancesController.list({ groupId: GROUP_ID }),
      ).rejects.toThrow(AccessDeniedError);
    });

    it("batch-hydrates UserResource via a single usersService.listByIds call", async () => {
      const balanceRows = [
        {
          group_id: GROUP_ID,
          user_id: USER_1_ID,
          currency: "USD",
          balance_cents: 1500,
          unsettled_expense_count: 2,
          updated_at: "2026-01-10T00:00:00Z",
        },
        {
          group_id: GROUP_ID,
          user_id: USER_2_ID,
          currency: "USD",
          balance_cents: -1500,
          unsettled_expense_count: 2,
          updated_at: "2026-01-10T00:00:00Z",
        },
      ];
      const userRows = [
        {
          id: USER_1_ID,
          full_name: "Alice",
          email: "alice@example.com",
          phone_number: null,
          phone_verified: false,
          timezone: "UTC",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
        {
          id: USER_2_ID,
          full_name: "Bob",
          email: "bob@example.com",
          phone_number: null,
          phone_verified: false,
          timezone: "UTC",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ];

      const { client, rawClient } = createWrappedMockClient([
        { data: ACTIVE_MEMBER, error: null },
        { data: balanceRows, error: null },
        { data: userRows, error: null },
      ]);
      getClientMock.mockResolvedValue(client);

      const response = await groupBalancesController.list({ groupId: GROUP_ID });

      expect(rawClient.from).toHaveBeenCalledTimes(3);
      expect(response.meta).toEqual({ groupId: GROUP_ID, totalCount: 2 });
      expect(response.data[0].user.fullName).toBe("Alice");
      expect(response.data[1].user.fullName).toBe("Bob");
      expect(response.data[0].balanceCents).toBe(1500);
    });
  });

  describe("groupDebtsController", () => {
    it("validates groupId inline with Zod", async () => {
      await expect(groupDebtsController.list({})).rejects.toThrow(
        ValidationError,
      );
    });

    it("propagates RecordNotFoundError and propagates other errors", async () => {
      const { client } = createWrappedMockClient([
        { data: ACTIVE_MEMBER, error: null },
        { data: [], error: null },
        { data: ACTIVE_MEMBER, error: null },
        { data: null, error: { code: "XX000", message: "DB error" } },
      ]);
      getClientMock.mockResolvedValue(client);

      await expect(
        groupDebtsController.list({ groupId: GROUP_ID }),
      ).rejects.toThrow(RecordNotFoundError);

      await expect(
        groupDebtsController.list({ groupId: GROUP_ID }),
      ).rejects.toThrow(DatabaseOperationError);
    });

    it("batch-hydrates payer and recipient UserResources in a single users query", async () => {
      const debtRows = [
        {
          id: "77777777-7777-4777-8777-777777777777",
          group_id: GROUP_ID,
          payer_id: USER_2_ID,
          recipient_id: USER_1_ID,
          amount_cents: 1500,
          currency: "USD",
          updated_at: "2026-01-10T00:00:00Z",
        },
      ];
      const userRows = [
        {
          id: USER_1_ID,
          full_name: "Alice",
          email: "alice@example.com",
          phone_number: null,
          phone_verified: false,
          timezone: "UTC",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
        {
          id: USER_2_ID,
          full_name: "Bob",
          email: "bob@example.com",
          phone_number: null,
          phone_verified: false,
          timezone: "UTC",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: null,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
        },
      ];

      const { client, rawClient } = createWrappedMockClient([
        { data: ACTIVE_MEMBER, error: null },
        { data: debtRows, error: null },
        { data: userRows, error: null },
      ]);
      getClientMock.mockResolvedValue(client);

      const response = await groupDebtsController.list({ groupId: GROUP_ID });

      expect(rawClient.from).toHaveBeenCalledTimes(3);
      expect(response.meta).toEqual({ groupId: GROUP_ID, totalCount: 1 });
      expect(response.data[0].payer.fullName).toBe("Bob");
      expect(response.data[0].recipient.fullName).toBe("Alice");
      expect(response.data[0].amountCents).toBe(1500);
    });
  });

  describe("groupCycleSummariesController", () => {
    it("validates query params inline with Zod", async () => {
      await expect(groupCycleSummariesController.list({})).rejects.toThrow(
        ValidationError,
      );
      await expect(
        groupCycleSummariesController.list({
          groupId: GROUP_ID,
          cycleSlug: "   ",
        }),
      ).rejects.toThrow(ValidationError);
    });

    it("propagates RecordNotFoundError and propagates other errors", async () => {
      const { client } = createWrappedMockClient([
        { data: ACTIVE_MEMBER, error: null },
        { data: [], error: null },
        { data: ACTIVE_MEMBER, error: null },
        { data: null, error: { code: "42501", message: "Forbidden" } },
      ]);
      getClientMock.mockResolvedValue(client);

      await expect(
        groupCycleSummariesController.list({ groupId: GROUP_ID }),
      ).rejects.toThrow(RecordNotFoundError);

      await expect(
        groupCycleSummariesController.list({ groupId: GROUP_ID }),
      ).rejects.toThrow(AccessDeniedError);
    });

    it("fetches single cycle summary when cycleSlug is provided and lists all otherwise", async () => {
      const summaryRow = {
        id: "88888888-8888-4888-8888-888888888888",
        group_id: GROUP_ID,
        billing_cycle_id: null,
        cycle_slug: "2026-01",
        currency: "USD",
        total_expenses_cents: 5000,
        total_settled_cents: 2500,
        transaction_count: 3,
        category_totals: [
          { category: "Groceries", amount_cents: 5000, transaction_count: 3 },
        ],
        member_totals: [
          { user_id: USER_1_ID, paid_cents: 5000, share_cents: 2500 },
          { user_id: USER_2_ID, paid_cents: 0, share_cents: 2500 },
        ],
        updated_at: "2026-01-15T00:00:00Z",
      };

      const { client } = createWrappedMockClient([
        { data: ACTIVE_MEMBER, error: null },
        { data: [summaryRow], error: null },
        { data: ACTIVE_MEMBER, error: null },
        { data: [summaryRow], error: null },
      ]);
      getClientMock.mockResolvedValue(client);

      const singleRes = await groupCycleSummariesController.list({
        groupId: GROUP_ID,
        cycleSlug: "2026-01",
      });
      expect(singleRes.data).toHaveLength(1);
      expect(singleRes.data[0].cycleSlug).toBe("2026-01");
      expect(singleRes.meta).toEqual({
        groupId: GROUP_ID,
        cycleSlug: "2026-01",
        totalCount: 1,
      });

      const listRes = await groupCycleSummariesController.list({
        groupId: GROUP_ID,
      });
      expect(listRes.data).toHaveLength(1);
      expect(listRes.meta).toEqual({
        groupId: GROUP_ID,
        totalCount: 1,
      });
    });
  });
});
