// @vitest-environment jsdom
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
import { serializeExpensesReportCsv } from "@/utils/export";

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
  const actual = await importOriginal<typeof import("@/services/expenses.service")>();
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

import { app } from "@/app/api/[[...route]]/route";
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

describe("Shared Controllers, Hono Routes & Client-Side Export", () => {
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

  it("matches GET /api/expenses HTTP response with expensesController.list parity", async () => {
    const res = await app.request(
      `/api/expenses?groupId=${GRP_1}&cycleSlug=2026-12&page=1&pageSize=10`,
    );
    expect(res.status).toBe(200);
    const httpBody = await res.json();

    const controllerResult = await expensesController.list({
      groupId: GRP_1,
      cycleSlug: "2026-12",
      page: 1,
      pageSize: 10,
    });
    expect(httpBody).toEqual(controllerResult);
    expect(httpBody.data).toHaveLength(1);
    expect(httpBody.data[0].groupName).toBe("Apt 4B");
    expect(httpBody.meta.pagination.totalItems).toBe(1);
  });

  it("handles POST, PATCH, DELETE /api/expenses and GET /api/expenses/report", async () => {
    const createRes = await app.request("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_1,
        description: "Trader Joe's",
        category: "Groceries",
        amountCents: 10_000,
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = await createRes.json();
    const directCreated = await expensesController.create({
      groupId: GRP_1,
      description: "Trader Joe's",
      category: "Groceries",
      amountCents: 10_000,
    });
    expect(createdBody).toEqual(directCreated);

    const patchRes = await app.request(`/api/expenses/${EXP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_1, description: "Updated Groceries" }),
    });
    expect(patchRes.status).toBe(200);

    const delRes = await app.request(`/api/expenses/${EXP_1}?groupId=${GRP_1}`, {
      method: "DELETE",
    });
    expect(delRes.status).toBe(200);

    const reportRes = await app.request(`/api/expenses/report?groupId=${GRP_1}`);
    expect(reportRes.status).toBe(200);
    expect(await reportRes.json()).toEqual(
      await expenseReportsController.getReport({ groupId: GRP_1 }),
    );
  });

  it("handles settlements and billing-cycles routes with controller parity", async () => {
    const listRes = await app.request(`/api/settlements?groupId=${GRP_1}`);
    expect(listRes.status).toBe(200);
    expect(await listRes.json()).toEqual(
      await settlementsController.list({ groupId: GRP_1 }),
    );

    const confirmRes = await app.request(
      `/api/settlements/${SET_1}/confirm?groupId=${GRP_1}`,
      { method: "POST" },
    );
    expect(confirmRes.status).toBe(200);

    const closeRes = await app.request("/api/billing-cycles/close", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ groupId: GRP_1, cycleSlug: "2026-12" }),
    });
    expect(closeRes.status).toBe(200);
    expect(await closeRes.json()).toEqual(
      await billingCyclesController.close({ groupId: GRP_1, cycleSlug: "2026-12" }),
    );
  });

  it("exports CSV with formula-injection protection", () => {
    const csv = serializeExpensesReportCsv([
      {
        id: EXP_1,
        groupName: "Apt 4B",
        expenseDate: TS,
        description: "=SUM(1,2)",
        category: "Groceries",
        payer: { fullName: "Alex Rivera" },
        amountCents: 10000,
        currency: "USD",
        splitMethod: "EQUAL",
        isLocked: false,
      },
    ]);
    expect(csv).toContain("'=SUM(1,2)");
    expect(csv).toContain("Alex Rivera");
  });
});
