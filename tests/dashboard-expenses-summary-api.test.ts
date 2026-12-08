import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiErrorResponse, ApiResponse } from "@/dto/common";
import type { ExpenseResource, ListExpensesOutput } from "@/dto/expenses";
import type {
  DashboardSummaryMeta,
  DashboardSummaryResource,
} from "@/services/expenses";

const getUserMock = vi.fn();

interface InMemoryDb {
  users: Array<{
    id: string;
    full_name: string;
    display_currency?: string;
    base_currency: string;
    personal_share_cap_cents: number | null;
  }>;
  groups: Array<{
    id: string;
    name: string;
    slug: string;
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    base_currency: string;
    default_split_mode: "EQUAL" | "CUSTOM_RATIOS";
    operational_budget_cents: number | null;
    billing_cycle_anchor_day: number;
    cycle_reset_day?: number;
    auto_settle_on_reset?: boolean;
    created_at: string;
  }>;
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    joined_at: string;
  }>;
  expenses: Array<Record<string, unknown>>;
  settlements: Array<Record<string, unknown>>;
  billing_cycles: Array<Record<string, unknown>>;
  settlement_handles: Array<Record<string, unknown>>;
  reminder_logs: Array<Record<string, unknown>>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter =
    | { op: "eq" | "neq" | "in"; col: string; val: unknown }
    | { op: "is"; col: string; val: null };

  function applyFilters<T extends object>(rows: T[] = [], filters: Filter[]): T[] {
    return rows.filter((row) =>
      filters.every((f) => {
        const rec = row as Record<string, unknown>;
        if (f.op === "eq") return rec[f.col] === f.val;
        if (f.op === "neq") return rec[f.col] !== f.val;
        if (f.op === "in" && Array.isArray(f.val)) {
          return f.val.includes(rec[f.col]);
        }
        if (f.op === "is") return rec[f.col] === f.val;
        return true;
      }),
    );
  }

  function makeTable<T extends object>(rows: T[]) {
    return {
      select: () => {
        const filters: Filter[] = [];
        let orderCol: string | null = null;
        let orderAsc = true;

        const run = async () => {
          let result = applyFilters(rows, filters).map((r) => ({ ...r }));
          if (orderCol) {
            const col = orderCol;
            result = result.sort((a, b) => {
              const av = String((a as Record<string, unknown>)[col] ?? "");
              const bv = String((b as Record<string, unknown>)[col] ?? "");
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          return { data: result, error: null };
        };

        const builder = {
          eq: (col: string, val: unknown) => {
            filters.push({ op: "eq", col, val });
            return builder;
          },
          neq: (col: string, val: unknown) => {
            filters.push({ op: "neq", col, val });
            return builder;
          },
          in: (col: string, val: unknown[]) => {
            filters.push({ op: "in", col, val });
            return builder;
          },
          is: (col: string, val: null) => {
            filters.push({ op: "is", col, val });
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          maybeSingle: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            run().then(onFulfilled),
        };
        return builder;
      },
    };
  }

  return {
    auth: { getUser: getUserMock },
    from: (table: keyof InMemoryDb) => makeTable(db[table] as object[]),
  };
}

let activeDb: InMemoryDb;

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: () => true,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
}));

import { GET as dashboardGet } from "@/app/api/dashboard/route";
import { GET as expensesGet } from "@/app/api/expenses/route";

describe("Issue #160 — GET /api/dashboard & GET /api/expenses Canonical Summary Endpoints", () => {
  const grpAptId = "11111111-1111-4111-8111-111111111111";
  const grpOtherId = "22222222-2222-4222-8222-222222222222";
  const grpMissingId = "33333333-3333-4333-8333-333333333333";

  beforeEach(() => {
    getUserMock.mockReset();
    activeDb = {
      users: [
        {
          id: "u-alex",
          full_name: "Alex Rivera",
          display_currency: "USD",
          base_currency: "USD",
          personal_share_cap_cents: 200000,
        },
        {
          id: "u-elena",
          full_name: "Elena Rostova",
          display_currency: "USD",
          base_currency: "USD",
          personal_share_cap_cents: null,
        },
      ],
      groups: [
        {
          id: grpAptId,
          name: "Apt 4B",
          slug: "apt-4b",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          operational_budget_cents: 300000,
          billing_cycle_anchor_day: 1,
          created_at: "2026-10-01T00:00:00.000Z",
        },
        {
          id: grpOtherId,
          name: "Private Group",
          slug: "private-group",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          created_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: grpAptId,
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: grpAptId,
          user_id: "u-elena",
          role: "MEMBER",
          status: "ACTIVE",
          joined_at: "2026-10-02T00:00:00.000Z",
        },
        {
          group_id: grpOtherId,
          user_id: "u-elena",
          role: "ADMIN",
          status: "ACTIVE",
          joined_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: grpAptId,
          created_by: "u-alex",
          paid_by: "u-alex",
          description: "Whole Foods Market",
          category: "Groceries",
          expense_date: "2026-11-12T12:00:00.000Z",
          amount_cents: 10000,
          currency: "USD",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: "u-alex", share_cents: 5000 },
            { user_id: "u-elena", share_cents: 5000 },
          ],
          receipt_url: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
        {
          id: "exp-2",
          group_id: grpAptId,
          created_by: "u-elena",
          paid_by: "u-elena",
          description: "Electric Bill",
          category: "Housing & Utilities",
          expense_date: "2026-11-15T12:00:00.000Z",
          amount_cents: 6000,
          currency: "USD",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: "u-alex", share_cents: 3000 },
            { user_id: "u-elena", share_cents: 3000 },
          ],
          receipt_url: null,
          adjustment_for_expense_id: null,
          is_locked: false,
          deleted_at: null,
        },
      ],
      settlements: [],
      billing_cycles: [],
      settlement_handles: [],
      reminder_logs: [],
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("enforces 401, 400, 403, and 404 with canonical ApiErrorResponse envelope", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const unauthRes = await dashboardGet(
      new NextRequest("http://localhost:3000/api/dashboard"),
    );
    expect(unauthRes.status).toBe(401);
    const unauthJson = (await unauthRes.json()) as ApiErrorResponse;
    expect(unauthJson.code).toBe("UNAUTHORIZED");

    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex" } },
      error: null,
    });

    const badCycleRes = await expensesGet(
      new NextRequest("http://localhost:3000/api/expenses?cycle=2026-99"),
    );
    expect(badCycleRes.status).toBe(400);
    expect(((await badCycleRes.json()) as ApiErrorResponse).code).toBe(
      "INVALID_CYCLE",
    );

    const forbiddenRes = await dashboardGet(
      new NextRequest(`http://localhost:3000/api/dashboard?group=${grpOtherId}`),
    );
    expect(forbiddenRes.status).toBe(403);
    expect(((await forbiddenRes.json()) as ApiErrorResponse).code).toBe(
      "FORBIDDEN",
    );

    const notFoundRes = await expensesGet(
      new NextRequest(`http://localhost:3000/api/expenses?group=${grpMissingId}`),
    );
    expect(notFoundRes.status).toBe(404);
    expect(((await notFoundRes.json()) as ApiErrorResponse).code).toBe(
      "NOT_FOUND",
    );
  });

  it("GET /api/expenses returns hydrated ExpenseResource[] and server-computed summary/breakdowns/balances in meta", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex" } },
      error: null,
    });

    const res = await expensesGet(
      new NextRequest(
        `http://localhost:3000/api/expenses?group=${grpAptId}&cycle=2026-11&cat=Groceries&q=Whole`,
      ),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as ApiResponse<
      ExpenseResource[],
      Omit<ListExpensesOutput, "expenses">
    >;

    expect(json.data).toHaveLength(1);
    expect(json.data[0].id).toBe("exp-1");
    expect(json.data[0].payerName).toBe("Alex Rivera");
    expect(json.data[0].groupName).toBe("Apt 4B");
    expect(json.data[0].isLocked).toBe(false);
    expect(json.meta?.summary.totalGroupExpensesCents).toBe(16000);
    expect(json.meta?.summary.personalShareCents).toBe(8000);
    expect(json.meta?.categoryBreakdown.length).toBeGreaterThan(0);
    expect(json.meta?.peerBalances).toHaveLength(2);
    expect(json.meta?.simplifiedDebts).toHaveLength(1);
    expect(json.meta?.simplifiedDebts[0].amountCents).toBe(2000);
  });

  it("GET /api/dashboard returns canonical summary, categoryBreakdown, peerBalances, and recentExpenses", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "u-alex" } },
      error: null,
    });

    const res = await dashboardGet(
      new NextRequest(
        `http://localhost:3000/api/dashboard?group=${grpAptId}&cycle=2026-11&page=1&pageSize=1`,
      ),
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as ApiResponse<
      DashboardSummaryResource,
      DashboardSummaryMeta
    >;

    expect(json.data.summary.totalGroupExpensesCents).toBe(16000);
    expect(json.data.summary.owedToYouCents).toBe(2000);
    expect(json.data.categoryBreakdown).toHaveLength(2);
    expect(json.data.peerBalances).toHaveLength(2);
    expect(json.data.recentExpenses).toHaveLength(1);
    expect(json.meta?.groupId).toBe(grpAptId);
    expect(json.meta?.cycleSlug).toBe("2026-11");
    expect(json.meta?.totalExpenseCount).toBe(2);
    expect(json.meta?.pagination?.totalPages).toBe(2);
  });
});
