import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiErrorResponse } from "@/dto/common";
import type { ListExpensesResponse } from "@/dto/expenses";
import type { ListGroupBalancesResponse } from "@/dto/group-balances";
import type { ListGroupCycleSummariesResponse } from "@/dto/group-cycle-summaries";
import type { ListGroupDebtsResponse } from "@/dto/group-debts";

const getUserMock = vi.fn();

interface InMemoryDb {
  users: Array<{
    id: string;
    full_name: string;
    email: string;
    phone_number: string | null;
    phone_verified: boolean;
    timezone: string;
    base_currency: string;
    display_currency: string;
    personal_share_cap_cents: number | null;
    created_at: string;
    updated_at: string;
  }>;
  groups: Array<{
    id: string;
    name: string;
    slug: string;
    group_type: "RESIDENTIAL" | "TRIP" | "RECURRING";
    category: "HOME" | "TRIP" | "DINING" | "UTILITIES" | "OTHER";
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    base_currency: string;
    split_mode: "EQUAL" | "PERCENTAGE" | "SHARES" | "CUSTOM";
    operational_budget_cents: number | null;
    billing_cycle_anchor_day: number;
    cycle_reset_day: number;
    trip_auto_archive_enabled: boolean;
    trip_auto_archive_days: number;
    residential_lease_prompt_enabled: boolean;
    zero_balance_since: string | null;
    lease_prompt_snoozed_until: string | null;
    archived_at: string | null;
    archived_by: string | null;
    invite_token: string;
    invite_token_version: number;
    created_by: string | null;
    created_at: string;
    updated_at: string;
  }>;
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    share_percentage: number;
    share_units: number;
    joined_at: string;
  }>;
  expenses: Array<Record<string, unknown>>;
  group_balances: Array<Record<string, unknown>>;
  group_debts: Array<Record<string, unknown>>;
  group_cycle_summaries: Array<Record<string, unknown>>;
}

function createInMemorySupabase(db: InMemoryDb) {
  type Filter =
    | { op: "eq" | "neq" | "in"; col: string; val: unknown }
    | { op: "is"; col: string; val: null }
    | { op: "ilike"; col: string; pattern: string };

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
        if (f.op === "ilike") {
          const needle = f.pattern.replace(/^%|%$/g, "").toLowerCase();
          return String(rec[f.col] ?? "").toLowerCase().includes(needle);
        }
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
        let rangeBounds: [number, number] | null = null;

        const run = async () => {
          let result = applyFilters(rows, filters).map((r) => ({ ...r }));
          const totalCount = result.length;
          if (orderCol) {
            const col = orderCol;
            result = result.sort((a, b) => {
              const av = String((a as Record<string, unknown>)[col] ?? "");
              const bv = String((b as Record<string, unknown>)[col] ?? "");
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }
          if (rangeBounds) {
            result = result.slice(rangeBounds[0], rangeBounds[1] + 1);
          }
          return { data: result, count: totalCount, error: null };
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
          ilike: (col: string, pattern: string) => {
            filters.push({ op: "ilike", col, pattern });
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          range: (from: number, to: number) => {
            rangeBounds = [from, to];
            return builder;
          },
          single: async () => {
            const { data } = await run();
            if (!data[0]) {
              return { data: null, error: { code: "PGRST116", message: "No rows" } };
            }
            return { data: data[0], error: null };
          },
          maybeSingle: async () => {
            const { data } = await run();
            return { data: data[0] ?? null, error: null };
          },
          then: (
            onFulfilled: (val: { data: T[]; count: number; error: null }) => unknown,
          ) => run().then(onFulfilled),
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

vi.mock("@/lib/auth/guards", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/auth/guards")>();
  return {
    ...actual,
    hasSupabaseEnv: () => true,
  };
});

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => createInMemorySupabase(activeDb),
  createWrappedClient: async () => wrapSupabaseClient(createInMemorySupabase(activeDb) as never),
}));

import { app } from "@/app/api/[[...route]]/route";

describe("Issue #160 — Flat Ledger Endpoints (/api/expenses, /balances, /debts, /cycle-summaries)", () => {
  const grpAptId = "11111111-1111-4111-8111-111111111111";
  const grpOtherId = "22222222-2222-4222-8222-222222222222";
  const userAlexId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const userElenaId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const TS = "2026-11-12T12:00:00.000Z";

  beforeEach(() => {
    getUserMock.mockReset();
    activeDb = {
      users: [
        {
          id: userAlexId,
          full_name: "Alex Rivera",
          email: "alex@example.com",
          phone_number: null,
          phone_verified: false,
          timezone: "UTC",
          base_currency: "USD",
          display_currency: "USD",
          personal_share_cap_cents: 200000,
          created_at: TS,
          updated_at: TS,
        },
        {
          id: userElenaId,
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
      groups: [
        {
          id: grpAptId,
          name: "Apt 4B",
          slug: "apt-4b",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          base_currency: "USD",
          split_mode: "EQUAL",
          operational_budget_cents: 300000,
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
          created_by: userAlexId,
          created_at: "2026-10-01T00:00:00.000Z",
          updated_at: "2026-10-01T00:00:00.000Z",
        },
        {
          id: grpOtherId,
          name: "Private Group",
          slug: "private-group",
          group_type: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          base_currency: "USD",
          split_mode: "EQUAL",
          operational_budget_cents: null,
          billing_cycle_anchor_day: 1,
          cycle_reset_day: 1,
          trip_auto_archive_enabled: false,
          trip_auto_archive_days: 14,
          residential_lease_prompt_enabled: true,
          zero_balance_since: null,
          lease_prompt_snoozed_until: null,
          archived_at: null,
          archived_by: null,
          invite_token: "tok-2",
          invite_token_version: 1,
          created_by: userElenaId,
          created_at: "2026-10-02T00:00:00.000Z",
          updated_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      group_members: [
        {
          group_id: grpAptId,
          user_id: userAlexId,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: grpAptId,
          user_id: userElenaId,
          role: "MEMBER",
          status: "ACTIVE",
          share_percentage: 50,
          share_units: 1,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
        {
          group_id: grpOtherId,
          user_id: userElenaId,
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 100,
          share_units: 1,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: grpAptId,
          created_by: userAlexId,
          paid_by: userAlexId,
          description: "Whole Foods Market",
          category: "Groceries",
          expense_date: "2026-11-12T12:00:00.000Z",
          amount_cents: 10000,
          currency: "USD",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: userAlexId, share_cents: 5000 },
            { user_id: userElenaId, share_cents: 5000 },
          ],
          receipt_url: null,
          is_locked: false,
          created_at: TS,
          updated_at: TS,
          deleted_at: null,
        },
        {
          id: "exp-2",
          group_id: grpAptId,
          created_by: userElenaId,
          paid_by: userElenaId,
          description: "Electric Bill",
          category: "Housing & Utilities",
          expense_date: "2026-11-15T12:00:00.000Z",
          amount_cents: 6000,
          currency: "USD",
          split_method: "EQUAL",
          split_breakdown: [
            { user_id: userAlexId, share_cents: 3000 },
            { user_id: userElenaId, share_cents: 3000 },
          ],
          receipt_url: null,
          is_locked: false,
          created_at: TS,
          updated_at: TS,
          deleted_at: null,
        },
      ],
      group_balances: [
        {
          group_id: grpAptId,
          user_id: userAlexId,
          currency: "USD",
          balance_cents: 2000,
          unsettled_expense_count: 2,
          updated_at: TS,
        },
        {
          group_id: grpAptId,
          user_id: userElenaId,
          currency: "USD",
          balance_cents: -2000,
          unsettled_expense_count: 2,
          updated_at: TS,
        },
      ],
      group_debts: [
        {
          id: "debt-1",
          group_id: grpAptId,
          payer_id: userElenaId,
          recipient_id: userAlexId,
          amount_cents: 2000,
          currency: "USD",
          updated_at: TS,
        },
      ],
      group_cycle_summaries: [
        {
          id: "gcs-1",
          group_id: grpAptId,
          billing_cycle_id: null,
          cycle_slug: "2026-11",
          currency: "USD",
          total_expenses_cents: 16000,
          total_settled_cents: 0,
          transaction_count: 2,
          category_totals: [
            { category: "Groceries", amount_cents: 10000, transaction_count: 1 },
            { category: "Housing & Utilities", amount_cents: 6000, transaction_count: 1 },
          ],
          member_totals: [
            { user_id: userAlexId, paid_cents: 10000, share_cents: 8000 },
            { user_id: userElenaId, paid_cents: 6000, share_cents: 8000 },
          ],
          updated_at: TS,
        },
      ],
    };
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("returns 404 for removed /api/dashboard and enforces auth on /api/expenses", async () => {
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    const legacyRes = await app.request("http://localhost:3000/api/dashboard");
    expect(legacyRes.status).toBe(404);

    const unauthRes = await app.request(
      `http://localhost:3000/api/expenses?groupId=${grpAptId}&ownership=paid-by-me`,
    );
    expect(unauthRes.status).toBe(401);
    const unauthJson = (await unauthRes.json()) as ApiErrorResponse;
    expect(unauthJson.code).toBe("UNAUTHENTICATED");
  });

  it("GET /api/expenses returns hydrated ExpenseResource[] with payer.fullName", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: userAlexId } },
      error: null,
    });

    const res = await app.request(
      `http://localhost:3000/api/expenses?groupId=${grpAptId}&cycleSlug=2026-11&category=Groceries&searchQuery=Whole`,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as ListExpensesResponse;

    expect(json.data).toHaveLength(1);
    expect(json.data[0].id).toBe("exp-1");
    expect(json.data[0].payer.fullName).toBe("Alex Rivera");
    expect(json.data[0].groupName).toBe("Apt 4B");
    expect(json.data[0].isLocked).toBe(false);
    expect(json.meta?.totalCount).toBe(1);
  });

  it("GET /api/groups/:groupId/balances, /debts, and /cycle-summaries return canonical resources", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: userAlexId } },
      error: null,
    });

    const balRes = await app.request(
      `http://localhost:3000/api/groups/${grpAptId}/balances`,
    );
    expect(balRes.status).toBe(200);
    const balJson = (await balRes.json()) as ListGroupBalancesResponse;
    expect(balJson.data).toHaveLength(2);
    expect(balJson.data[0].balanceCents).toBe(2000);

    const debtsRes = await app.request(
      `http://localhost:3000/api/groups/${grpAptId}/debts`,
    );
    expect(debtsRes.status).toBe(200);
    const debtsJson = (await debtsRes.json()) as ListGroupDebtsResponse;
    expect(debtsJson.data).toHaveLength(1);
    expect(debtsJson.data[0].amountCents).toBe(2000);
    expect(debtsJson.data[0].payer.fullName).toBe("Elena Rostova");
    expect(debtsJson.data[0].recipient.fullName).toBe("Alex Rivera");

    const summaryRes = await app.request(
      `http://localhost:3000/api/groups/${grpAptId}/cycle-summaries?cycleSlug=2026-11`,
    );
    expect(summaryRes.status).toBe(200);
    const summaryJson = (await summaryRes.json()) as ListGroupCycleSummariesResponse;
    expect(summaryJson.data).toHaveLength(1);
    expect(summaryJson.data[0].totalExpensesCents).toBe(16000);
    expect(summaryJson.data[0].categoryTotals).toHaveLength(2);
  });
});
