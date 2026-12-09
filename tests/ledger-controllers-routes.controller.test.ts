import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  PAYMENT_RAIL,
  SETTLEMENT_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
} from "@/types";

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const GRP_1 = "22222222-2222-4222-8222-222222222201";
const EXP_1 = "33333333-3333-4333-8333-333333333301";
const SET_1 = "44444444-4444-4444-8444-444444444401";
const CYC_1 = "55555555-5555-4555-8555-555555555501";
const TS = "2026-12-05T12:00:00.000Z";

const {
  listExpensesMock,
  getExpenseByIdMock,
  listReportsMock,
  createExpenseAtomicMock,
  updateExpenseAtomicMock,
  softDeleteExpenseAtomicMock,
  listSettlementsMock,
  createSettlementAtomicMock,
  confirmSettlementAtomicMock,
  deleteSettlementAtomicMock,
  listBillingCyclesMock,
  getBillingCycleByIdMock,
  closeBillingCycleAtomicMock,
  listGroupsMock,
  listGroupsByIdsMock,
  getGroupByIdMock,
  listGroupMembersMock,
  getMemberMock,
  listUsersByIdsMock,
  getUserIdMock,
} = vi.hoisted(() => ({
  listExpensesMock: vi.fn(),
  getExpenseByIdMock: vi.fn(),
  listReportsMock: vi.fn(),
  createExpenseAtomicMock: vi.fn(),
  updateExpenseAtomicMock: vi.fn(),
  softDeleteExpenseAtomicMock: vi.fn(),
  listSettlementsMock: vi.fn(),
  createSettlementAtomicMock: vi.fn(),
  confirmSettlementAtomicMock: vi.fn(),
  deleteSettlementAtomicMock: vi.fn(),
  listBillingCyclesMock: vi.fn(),
  getBillingCycleByIdMock: vi.fn(),
  closeBillingCycleAtomicMock: vi.fn(),
  listGroupsMock: vi.fn(),
  listGroupsByIdsMock: vi.fn(),
  getGroupByIdMock: vi.fn(),
  listGroupMembersMock: vi.fn(),
  getMemberMock: vi.fn(),
  listUsersByIdsMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/services/expenses.service", async (importOriginal) => {
  const actual = await importOriginal<{ expensesService: Record<string, unknown> }>();
  return {
    expensesService: {
      ...actual.expensesService,
      list: listExpensesMock,
      getById: getExpenseByIdMock,
    },
  };
});

vi.mock("@/services/expense-reports.service", () => ({
  expenseReportsService: {
    list: listReportsMock,
  },
}));

vi.mock("@/services/settlements.service", () => ({
  settlementsService: {
    list: listSettlementsMock,
    listByGroup: listSettlementsMock,
  },
}));

vi.mock("@/services/billing-cycles.service", () => ({
  billingCyclesService: {
    listByGroup: listBillingCyclesMock,
    getById: getBillingCycleByIdMock,
  },
}));

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    createExpenseAtomic: createExpenseAtomicMock,
    updateExpenseAtomic: updateExpenseAtomicMock,
    deleteExpenseAtomic: softDeleteExpenseAtomicMock,
    softDeleteExpenseAtomic: softDeleteExpenseAtomicMock,
    createSettlementAtomic: createSettlementAtomicMock,
    confirmSettlementAtomic: confirmSettlementAtomicMock,
    deleteSettlementAtomic: deleteSettlementAtomicMock,
    closeBillingCycleAtomic: closeBillingCycleAtomicMock,
  },
}));

vi.mock("@/services/groups.service", () => ({
  groupsService: {
    list: listGroupsMock,
    listByIds: listGroupsByIdsMock,
    getById: getGroupByIdMock,
  },
}));

vi.mock("@/services/group-members.service", () => ({
  groupMembersService: {
    listByGroup: listGroupMembersMock,
    getByGroupAndUser: getMemberMock,
  },
}));

vi.mock("@/services/users.service", () => ({
  usersService: {
    listByIds: listUsersByIdsMock,
  },
}));

vi.mock("@/services/session.service", () => ({
  sessionService: {
    getUserId: getUserIdMock,
    resolveRateLimitActorKey: vi.fn(() => Promise.resolve(U_ALEX)),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

import { billingCyclesController } from "@/controllers/billing-cycles.controller";
import { expenseReportsController } from "@/controllers/expense-reports.controller";
import { expensesController } from "@/controllers/expenses.controller";
import { settlementsController } from "@/controllers/settlements.controller";

const SAMPLE_GROUP = {
  id: GRP_1,
  name: "Apt 4B",
  slug: "apt-4b",
  group_type: GROUP_TYPE.RESIDENTIAL,
  category: GROUP_CATEGORY.HOME,
  status: GROUP_STATUS.ACTIVE,
  base_currency: "USD",
  split_mode: SPLIT_MODE.EQUAL,
  operational_budget_cents: 200_000,
  billing_cycle_anchor_day: 1,
  cycle_reset_day: 1,
  trip_auto_archive_enabled: false,
  trip_auto_archive_days: 14,
  residential_lease_prompt_enabled: true,
  zero_balance_since: null,
  lease_prompt_snoozed_until: null,
  archived_at: null,
  archived_by: null,
  invite_token: "tok-1",
  invite_token_version: 1,
  created_by: U_ALEX,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_EXPENSE = {
  id: EXP_1,
  group_id: GRP_1,
  created_by: U_ALEX,
  paid_by: U_ALEX,
  description: "Trader Joe's",
  category: "Groceries",
  expense_date: TS,
  amount_cents: 10_000,
  currency: "USD",
  split_method: SPLIT_METHOD.EQUAL,
  split_breakdown: [
    { user_id: U_ALEX, share_cents: 5_000 },
    { user_id: U_ELENA, share_cents: 5_000 },
  ],
  receipt_url: null,
  is_locked: false,
  deleted_at: null,
  created_at: TS,
  updated_at: TS,
};

const SAMPLE_SETTLEMENT = {
  id: SET_1,
  group_id: GRP_1,
  payer_id: U_ELENA,
  recipient_id: U_ALEX,
  amount_cents: 5_000,
  currency: "USD",
  payment_rail: PAYMENT_RAIL.VENMO,
  settlement_handle_id: null,
  status: SETTLEMENT_STATUS.PENDING_CONFIRMATION,
  confirmed_by: null,
  confirmed_at: null,
  settled_at: TS,
};

const SAMPLE_CYCLE = {
  id: CYC_1,
  group_id: GRP_1,
  period_start: "2026-12-01",
  period_end: "2026-12-31",
  status: "CLOSED" as const,
  closed_by: U_ALEX,
  closed_at: TS,
  created_at: TS,
};

describe("Shared Ledger Controllers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(U_ALEX);
    listUsersByIdsMock.mockResolvedValue([
      {
        id: U_ALEX,
        full_name: "Alex Rivera",
        email: "alex@example.com",
        phone_number: null,
        phone_verified: false,
        timezone: "UTC",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        created_at: TS,
        updated_at: TS,
      },
      {
        id: U_ELENA,
        full_name: "Elena Rostova",
        email: "elena@example.com",
        phone_number: null,
        phone_verified: false,
        timezone: "UTC",
        base_currency: "USD",
        display_currency: "USD",
        personal_share_cap_cents: null,
        created_at: TS,
        updated_at: TS,
      },
    ]);
    listGroupsMock.mockResolvedValue({ groups: [SAMPLE_GROUP], totalCount: 1 });
    listGroupsByIdsMock.mockResolvedValue([SAMPLE_GROUP]);
    getGroupByIdMock.mockResolvedValue(SAMPLE_GROUP);
    getMemberMock.mockResolvedValue({
      group_id: GRP_1,
      user_id: U_ALEX,
      role: MEMBER_ROLE.ADMIN,
      status: MEMBER_STATUS.ACTIVE,
      share_percentage: 50,
      share_units: 1,
      joined_at: TS,
    });
    listGroupMembersMock.mockResolvedValue({
      members: [
        { group_id: GRP_1, user_id: U_ALEX, role: MEMBER_ROLE.ADMIN, status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS },
        { group_id: GRP_1, user_id: U_ELENA, role: MEMBER_ROLE.MEMBER, status: MEMBER_STATUS.ACTIVE, share_percentage: 50, share_units: 1, joined_at: TS },
      ],
      totalCount: 2,
    });
    listExpensesMock.mockResolvedValue({ expenses: [SAMPLE_EXPENSE], totalCount: 1 });
    getExpenseByIdMock.mockResolvedValue(SAMPLE_EXPENSE);
    listReportsMock.mockResolvedValue({ reports: [], totalCount: 0, truncated: false, limit: 1000, lastSyncedAt: null });
    createExpenseAtomicMock.mockResolvedValue(SAMPLE_EXPENSE);
    updateExpenseAtomicMock.mockResolvedValue({ ...SAMPLE_EXPENSE, description: "Updated Groceries" });
    softDeleteExpenseAtomicMock.mockResolvedValue({ expenseId: EXP_1, deletedAt: TS });
    listSettlementsMock.mockResolvedValue({ settlements: [SAMPLE_SETTLEMENT], totalCount: 1 });
    createSettlementAtomicMock.mockResolvedValue(SAMPLE_SETTLEMENT);
    confirmSettlementAtomicMock.mockResolvedValue({
      ...SAMPLE_SETTLEMENT,
      status: SETTLEMENT_STATUS.CONFIRMED,
      confirmed_by: U_ALEX,
      confirmed_at: TS,
    });
    deleteSettlementAtomicMock.mockResolvedValue({ settlementId: SET_1, deletedAt: TS });
    listBillingCyclesMock.mockResolvedValue([]);
    getBillingCycleByIdMock.mockResolvedValue(SAMPLE_CYCLE);
    closeBillingCycleAtomicMock.mockResolvedValue({ billingCycleId: CYC_1, lockedExpenseCount: 1 });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns hydrated expenses and pagination metadata from expensesController.list", async () => {
    const controllerResult = await expensesController.list({
      groupId: GRP_1,
      cycleSlug: "2026-12",
      page: 1,
      pageSize: 10,
    });
    expect(controllerResult.data).toHaveLength(1);
    expect(controllerResult.data[0].groupName).toBe("Apt 4B");
    expect(controllerResult.meta?.pagination).toBeDefined();
    expect(controllerResult.meta?.pagination?.totalItems).toBe(1);
  });

  it("handles expensesController.create and expenseReportsController.getReport", async () => {
    const directCreated = await expensesController.create({
      groupId: GRP_1,
      description: "Trader Joe's",
      category: "Groceries",
      amountCents: 10_000,
    });
    expect(directCreated.data.id).toBe(EXP_1);
    expect(directCreated.data.description).toBe("Trader Joe's");

    const report = await expenseReportsController.getReport({ groupId: GRP_1 });
    expect(report.data).toEqual([]);
    expect(report.meta?.totalCount).toBe(0);
    expect(report.meta?.truncated).toBe(false);
  });

  it("handles settlementsController.list and billingCyclesController.close", async () => {
    const settlements = await settlementsController.list({ groupId: GRP_1 });
    expect(settlements.data).toHaveLength(1);
    expect(settlements.data[0].id).toBe(SET_1);

    const closed = await billingCyclesController.close({
      groupId: GRP_1,
      cycleSlug: "2026-12",
    });
    expect(closed.data.billingCycle.id).toBe(CYC_1);
    expect(closed.data.lockedExpenseCount).toBe(1);
  });
});
