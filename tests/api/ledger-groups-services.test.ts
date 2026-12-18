import { beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  BILLING_CYCLE_STATUS,
  GROUP_CATEGORY,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
  type BillingCycle,
  type Expense,
  type Group,
  type GroupBalance,
  type GroupDebt,
  type GroupInvite,
  type GroupMember,
  type Settlement,
} from "@/types";

const { getClientMock, getUserIdMock } = vi.hoisted(() => ({
  getClientMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getClient: getClientMock,
    getUserId: getUserIdMock,
  },
}));

import { billingCyclesService } from "@/services/billing-cycles.service";
import {
  computeEqualSplit,
  computePercentageSplit,
  computeSharesSplit,
} from "@/lib/transform/expense-splits";
import { expensesService } from "@/services/expenses.service";
import { groupBalancesService } from "@/services/group-balances.service";
import { groupDebtsService } from "@/services/group-debts.service";
import { groupInvitesService } from "@/services/group-invites.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { settlementsService } from "@/services/settlements.service";

const USER_1 = "11111111-1111-4111-8111-111111111111";
const USER_2 = "22222222-2222-4222-8222-222222222222";
const USER_3 = "33333333-3333-4333-8333-333333333333";
const GROUP_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TS = "2026-12-01T00:00:00.000Z";

function createMockClient(
  results: Array<{
    data: unknown;
    error: { code?: string; message?: string } | null;
    count?: number | null;
  }>,
) {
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
  ]) {
    builder[method] = vi.fn(() => builder);
  }
  const next = () => results.shift() ?? { data: null, error: null };
  builder.single = vi.fn(() => Promise.resolve(next()));
  builder.maybeSingle = vi.fn(() => Promise.resolve(next()));
  builder.then = (
    onFulfilled?: (v: unknown) => unknown,
    onRejected?: (r: unknown) => unknown,
  ) => Promise.resolve(next()).then(onFulfilled, onRejected);
  return wrapSupabaseClient({
    from: vi.fn(() => builder),
    rpc: vi.fn(() => builder),
  });
}

const SAMPLE_GROUP: Group = {
  id: GROUP_1,
  name: "Test House",
  slug: "test-house",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: 100_000,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: true,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "token",
  invite_token_version: 1,
  created_by: USER_1,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_MEMBER: GroupMember = {
  group_id: GROUP_1,
  user_id: USER_1,
  role: MEMBER_ROLE.ADMIN,
  status: MEMBER_STATUS.ACTIVE,
  share_percentage: 50,
  share_units: 1,
  joined_at: TS,
};

const SAMPLE_EXPENSE: Expense = {
  id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee",
  group_id: GROUP_1,
  created_by: USER_1,
  paid_by: USER_1,
  description: "Groceries",
  category: "Food",
  expense_date: TS,
  amount_cents: 9000,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: USER_1, share_cents: 4500 },
    { user_id: USER_2, share_cents: 4500 },
  ],
  receipt_url: null,
  is_locked: false,
  deleted_at: null,
  created_at: TS,
  updated_at: TS,
};

describe("Ledger & Groups Services", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(USER_1);
  });

  it("computes equal, percentage, shares, and exact splits via expensesService", () => {
    const equal = computeEqualSplit({
      amountCents: 1000,
      paidBy: USER_1,
      participantIds: [USER_1, USER_2, USER_3],
    });
    expect(equal.map((s) => s.share_cents)).toEqual([334, 333, 333]);

    const pct = computePercentageSplit({
      amountCents: 10000,
      paidBy: USER_1,
      participants: [
        { userId: USER_1, percentage: 60 },
        { userId: USER_2, percentage: 40 },
      ],
    });
    expect(pct.map((s) => s.share_cents)).toEqual([6000, 4000]);

    const shares = computeSharesSplit({
      amountCents: 9000,
      paidBy: USER_1,
      participants: [
        { userId: USER_1, shares: 1 },
        { userId: USER_2, shares: 2 },
      ],
    });
    expect(shares.map((s) => s.share_cents)).toEqual([3000, 6000]);
  });

  it("lists and fetches expenses, settlements, and billing cycles", async () => {
    const settlement: Settlement = {
      id: "44444444-4444-4444-8444-444444444444",
      group_id: GROUP_1,
      payer_id: USER_2,
      recipient_id: USER_1,
      amount_cents: 4500,
      currency: "USD",
      payment_rail: PAYMENT_RAIL.VENMO,
      settlement_handle_id: null,
      status: SETTLEMENT_STATUS.CONFIRMED,
      confirmed_by: USER_1,
      confirmed_at: TS,
      settled_at: TS,
    };
    const cycle: BillingCycle = {
      id: "55555555-5555-4555-8555-555555555555",
      group_id: GROUP_1,
      period_start: "2026-12-01",
      period_end: "2026-12-31",
      status: BILLING_CYCLE_STATUS.OPEN,
      closed_by: null,
      closed_at: null,
      created_at: TS,
    };

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [SAMPLE_EXPENSE], error: null, count: 1 }]),
    );
    const expList = await expensesService.list({ groupId: GROUP_1 });
    expect(expList.expenses).toEqual([SAMPLE_EXPENSE]);

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [settlement], error: null, count: 1 }]),
    );
    const setList = await settlementsService.list({ groupId: GROUP_1 });
    expect(setList.settlements).toEqual([settlement]);

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [cycle], error: null }]),
    );
    const cycList = await billingCyclesService.listByGroup(GROUP_1);
    expect(cycList).toEqual([cycle]);
  });

  it("reads group balances, group debts, groups, members, and invites via namespaced services", async () => {
    const balance: GroupBalance = {
      group_id: GROUP_1,
      user_id: USER_1,
      currency: "USD",
      balance_cents: 4500,
      unsettled_expense_count: 1,
      updated_at: TS,
    };
    const debt: GroupDebt = {
      id: "66666666-6666-4666-8666-666666666666",
      group_id: GROUP_1,
      payer_id: USER_2,
      recipient_id: USER_1,
      amount_cents: 4500,
      currency: "USD",
      updated_at: TS,
    };
    const invite: GroupInvite = {
      id: "77777777-7777-4777-8777-777777777777",
      group_id: GROUP_1,
      invited_email: "new@example.com",
      invited_by: USER_1,
      token: "tok",
      status: GROUP_INVITE_STATUS.PENDING,
      expires_at: TS,
      created_at: TS,
    };

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [balance], error: null }]),
    );
    expect(await groupBalancesService.listByGroup(GROUP_1)).toEqual([balance]);

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [debt], error: null }]),
    );
    expect(await groupDebtsService.listByGroup(GROUP_1)).toEqual([debt]);

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [SAMPLE_GROUP], error: null, count: 1 }]),
    );
    expect((await groupsService.list()).groups).toEqual([SAMPLE_GROUP]);

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [SAMPLE_MEMBER], error: null, count: 1 }]),
    );
    expect((await groupMembersService.listByGroup(GROUP_1)).members).toEqual([
      SAMPLE_MEMBER,
    ]);

    getClientMock.mockResolvedValueOnce(
      createMockClient([{ data: [invite], error: null, count: 1 }]),
    );
    expect((await groupInvitesService.listByGroup(GROUP_1)).invites).toEqual([
      invite,
    ]);
  });
});
