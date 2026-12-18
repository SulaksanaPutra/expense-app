// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import {
  GROUP_CATEGORY,
  GROUP_STATUS,
  GROUP_TYPE,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_METHOD,
  SPLIT_MODE,
} from "@/types";
import { serializeExpensesReportCsv } from "@/utils/export";

const U_ALEX = "11111111-1111-4111-8111-111111111101";
const U_ELENA = "11111111-1111-4111-8111-111111111102";
const GRP_1 = "22222222-2222-4222-8222-222222222201";
const EXP_1 = "33333333-3333-4333-8333-333333333301";
const TS = "2026-12-05T12:00:00.000Z";

const {
  listExpensesMock,
  getExpenseByIdMock,
  listReportsMock,
  createExpenseAtomicMock,
  updateExpenseAtomicMock,
  softDeleteExpenseAtomicMock,
  getUserIdMock,
  getClientMock,
} = vi.hoisted(() => ({
  listExpensesMock: vi.fn(),
  getExpenseByIdMock: vi.fn(),
  listReportsMock: vi.fn(),
  createExpenseAtomicMock: vi.fn(),
  updateExpenseAtomicMock: vi.fn(),
  softDeleteExpenseAtomicMock: vi.fn(),
  getUserIdMock: vi.fn(),
  getClientMock: vi.fn(),
}));

vi.mock("@/services/expenses.service", async (importOriginal) => {
  const actual = await importOriginal<{
    expensesService: Record<string, unknown>;
  }>();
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

vi.mock("@/services/transactions.service", () => ({
  transactionsService: {
    createExpenseAtomic: createExpenseAtomicMock,
    updateExpenseAtomic: updateExpenseAtomicMock,
    deleteExpenseAtomic: softDeleteExpenseAtomicMock,
    softDeleteExpenseAtomic: softDeleteExpenseAtomicMock,
  },
}));

vi.mock("@/lib/auth/session", () => ({
  authSession: {
    getUserId: getUserIdMock,
    getClient: getClientMock,
    resolveRateLimitActorKey: vi.fn(() => Promise.resolve(U_ALEX)),
    runWithRequestSessionCache: <T>(fn: () => Promise<T>) => fn(),
  },
}));

import { app } from "@/app/api/[[...route]]/route";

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
  "order",
  "limit",
  "range",
  "single",
  "maybeSingle",
] as const;

function createTableMockClient(tableRows: Record<string, unknown[]>) {
  return wrapSupabaseClient({
    from: vi.fn((table: string) => {
      let isSingle = false;
      const builder: Record<string, unknown> = Object.fromEntries(
        BUILDER_METHODS.map((m) => [
          m,
          vi.fn(() => {
            if (m === "single" || m === "maybeSingle") {
              isSingle = true;
            }
            return builder;
          }),
        ]),
      );
      builder.then = (
        onFulfilled?: (v: unknown) => unknown,
        onRejected?: (r: unknown) => unknown,
      ) => {
        const rows = tableRows[table] ?? [];
        const result = isSingle
          ? rows.length > 0
            ? { data: rows[0], error: null }
            : { data: null, error: { code: "PGRST116", message: "No rows" } }
          : { data: rows, error: null, count: rows.length };
        return Promise.resolve(result).then(onFulfilled, onRejected);
      };
      return builder;
    }),
    rpc: vi.fn(),
  });
}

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

describe("Ledger Expenses Hono Routes & Client-Side Export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getUserIdMock.mockResolvedValue(U_ALEX);
    getClientMock.mockResolvedValue(
      createTableMockClient({
        users: [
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
        ],
        groups: [SAMPLE_GROUP],
        group_members: [
          {
            group_id: GRP_1,
            user_id: U_ALEX,
            role: MEMBER_ROLE.ADMIN,
            status: MEMBER_STATUS.ACTIVE,
            share_percentage: 50,
            share_units: 1,
            joined_at: TS,
          },
          {
            group_id: GRP_1,
            user_id: U_ELENA,
            role: MEMBER_ROLE.MEMBER,
            status: MEMBER_STATUS.ACTIVE,
            share_percentage: 50,
            share_units: 1,
            joined_at: TS,
          },
        ],
      }),
    );
    listExpensesMock.mockResolvedValue({
      expenses: [SAMPLE_EXPENSE],
      totalCount: 1,
    });
    getExpenseByIdMock.mockResolvedValue(SAMPLE_EXPENSE);
    listReportsMock.mockResolvedValue({
      reports: [],
      totalCount: 0,
      truncated: false,
      limit: 1000,
      lastSyncedAt: null,
    });
    createExpenseAtomicMock.mockResolvedValue(SAMPLE_EXPENSE);
    updateExpenseAtomicMock.mockResolvedValue({
      ...SAMPLE_EXPENSE,
      description: "Updated Groceries",
    });
    softDeleteExpenseAtomicMock.mockResolvedValue({
      expenseId: EXP_1,
      deletedAt: TS,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("serves GET /api/expenses with hydrated payer and pagination metadata", async () => {
    const res = await app.request(
      `/api/expenses?groupId=${GRP_1}&cycleSlug=2026-12&page=1&pageSize=10`,
    );
    expect(res.status).toBe(200);
    const httpBody = (await res.json()) as {
      data: Array<{ groupId: string; payer: { fullName: string } }>;
      meta: { pagination: { totalItems: number } };
    };
    expect(httpBody.data).toHaveLength(1);
    expect(httpBody.data[0].groupId).toBe(GRP_1);
    expect(httpBody.data[0].payer.fullName).toBe("Alex Rivera");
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
    const createdBody = (await createRes.json()) as {
      data: { id: string; description: string };
    };
    expect(createdBody.data.id).toBe(EXP_1);
    expect(createdBody.data.description).toBe("Trader Joe's");

    const patchRes = await app.request(`/api/expenses/${EXP_1}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: GRP_1,
        description: "Updated Groceries",
      }),
    });
    expect(patchRes.status).toBe(200);

    const delRes = await app.request(
      `/api/expenses/${EXP_1}?groupId=${GRP_1}`,
      {
        method: "DELETE",
      },
    );
    expect(delRes.status).toBe(200);

    const reportRes = await app.request(
      `/api/expenses/report?groupId=${GRP_1}`,
    );
    expect(reportRes.status).toBe(200);
    const reportBody = (await reportRes.json()) as {
      data: unknown[];
      meta: { totalCount: number; truncated: boolean };
    };
    expect(reportBody.data).toEqual([]);
    expect(reportBody.meta.totalCount).toBe(0);
    expect(reportBody.meta.truncated).toBe(false);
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
