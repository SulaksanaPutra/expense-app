import { wrapSupabaseClient } from "@/lib/supabase/wrapper";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { matchesExpenseCategory } from "@/app/(app)/expenses/components/expenses-helpers";
import {
  computeExpensesKpiSummary,
  type LedgerGroupSummary,
} from "@/app/(app)/expenses/components/expenses-rollup";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { UserResource } from "@/dto/users";
import { serializeExpensesReportCsv } from "@/utils/export";
import { convertMinorUnitsToCurrency, getFallbackFxRate } from "@/utils/money";

const getUserMock = vi.fn();

interface InMemorySearchDb {
  group_members: Array<{
    group_id: string;
    user_id: string;
    role: "ADMIN" | "MEMBER";
    status: "ACTIVE" | "FORMER_MEMBER";
    share_percentage: number;
    joined_at: string;
  }>;
  groups: Array<{
    id: string;
    name: string;
    slug: string;
    base_currency: string;
    status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
    billing_cycle_anchor_day: number;
    created_at: string;
  }>;
  expenses: Array<{
    id: string;
    group_id: string;
    description: string;
    category: string;
    amount_cents: number;
    currency: string;
    expense_date: string;
    deleted_at: string | null;
  }>;
}

let activeDb: InMemorySearchDb;

function createInMemorySupabase(db: InMemorySearchDb) {
  function makeTable<T extends Record<string, unknown>>(rows: T[]) {
    return {
      select: () => {
        const filters: Array<
          | { op: "eq" | "neq" | "in"; col: string; val: unknown }
          | { op: "is"; col: string; val: null }
          | { op: "or"; expr: string }
          | { op: "ilike"; col: string; pattern: string }
        > = [];
        let orderCol: string | null = null;
        let orderAsc = true;
        let limitCount: number | null = null;

        const run = async () => {
          let result = rows.filter((row) =>
            filters.every((f) => {
              if (f.op === "eq") return row[f.col] === f.val;
              if (f.op === "neq") return row[f.col] !== f.val;
              if (f.op === "in" && Array.isArray(f.val)) {
                return f.val.includes(row[f.col]);
              }
              if (f.op === "is") return row[f.col] === f.val;
              if (f.op === "ilike") {
                const needle = f.pattern.replace(/%/g, "").toLowerCase();
                return String(row[f.col] ?? "").toLowerCase().includes(needle);
              }
              if (f.op === "or") {
                const match = /%([^%]+)%/.exec(f.expr);
                if (!match) return true;
                const needle = match[1].toLowerCase();
                return (
                  String(row.description ?? "")
                    .toLowerCase()
                    .includes(needle) ||
                  String(row.category ?? "")
                    .toLowerCase()
                    .includes(needle)
                );
              }
              return true;
            }),
          );

          if (orderCol) {
            const col = orderCol;
            result = [...result].sort((a, b) => {
              const av = String(a[col] ?? "");
              const bv = String(b[col] ?? "");
              return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
            });
          }

          if (limitCount !== null) {
            result = result.slice(0, limitCount);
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
          ilike: (col: string, pattern: string) => {
            filters.push({ op: "ilike", col, pattern });
            return builder;
          },
          or: (expr: string) => {
            filters.push({ op: "or", expr });
            return builder;
          },
          order: (col: string, opts?: { ascending?: boolean }) => {
            orderCol = col;
            orderAsc = opts?.ascending ?? true;
            return builder;
          },
          limit: (n: number) => {
            limitCount = n;
            return builder;
          },
          range: () => builder,
          then: (onFulfilled: (val: { data: T[]; error: null }) => unknown) =>
            run().then(onFulfilled),
        };

        return builder;
      },
    };
  }

  return {
    auth: { getUser: getUserMock },
    from: (table: keyof InMemorySearchDb) => {
      if (table === "group_members") return makeTable(db.group_members);
      if (table === "groups") return makeTable(db.groups);
      return makeTable(db.expenses);
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
  createWrappedClient: vi.fn(async () => wrapSupabaseClient(createInMemorySupabase(activeDb) as never)),
}));

import { app } from "@/app/api/[[...route]]/route";

const USERS: Record<string, UserResource> = {
  "u-alex": { id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com", avatarUrl: null },
  "u-elena": { id: "u-elena", fullName: "Elena Rostova", email: "elena@example.com", avatarUrl: null },
  "u-marcus": { id: "u-marcus", fullName: "Marcus Vance", email: "marcus@example.com", avatarUrl: null },
};

const GROUPS: LedgerGroupSummary[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 450000,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    members: [
      { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
      { userId: "u-marcus", fullName: "Marcus Vance", status: "ACTIVE" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: null,
    billingCycleAnchorDay: 15,
    cycleResetDay: 15,
    members: [
      { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
    ],
  },
];

describe("Expenses Ledger Rollups, Categories & CSV Export", () => {
  it("computes KPI metrics, personal share cap progress, MoM delta, and category totals", () => {
    const cycleSummaries: GroupCycleSummaryResource[] = [
      {
        id: "gcs-nov",
        groupId: "grp-apt4b",
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "USD",
        totalExpensesCents: 42000,
        totalSettledCents: 0,
        transactionCount: 2,
        categoryTotals: [
          { category: "Utilities", amountCents: 24000, transactionCount: 1 },
          { category: "Groceries & Food", amountCents: 18000, transactionCount: 1 },
        ],
        memberTotals: [
          { userId: "u-alex", paidCents: 18000, shareCents: 14000 },
          { userId: "u-elena", paidCents: 0, shareCents: 14000 },
          { userId: "u-marcus", paidCents: 24000, shareCents: 14000 },
        ],
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
    ];
    const prevCycleSummaries: GroupCycleSummaryResource[] = [
      {
        id: "gcs-oct",
        groupId: "grp-apt4b",
        billingCycleId: null,
        cycleSlug: "2026-10",
        currency: "USD",
        totalExpensesCents: 30000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [
          { category: "Groceries & Food", amountCents: 30000, transactionCount: 1 },
        ],
        memberTotals: [{ userId: "u-alex", paidCents: 30000, shareCents: 10000 }],
        updatedAt: "2026-10-31T00:00:00.000Z",
      },
    ];
    const balances: GroupBalanceResource[] = [
      {
        groupId: "grp-apt4b",
        userId: "u-alex",
        user: USERS["u-alex"],
        currency: "USD",
        balanceCents: 4000,
        unsettledExpenseCount: 2,
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
    ];
    const debts: GroupDebtResource[] = [
      {
        id: "debt-1",
        groupId: "grp-apt4b",
        payerId: "u-elena",
        payer: USERS["u-elena"],
        recipientId: "u-alex",
        recipient: USERS["u-alex"],
        amountCents: 4000,
        currency: "USD",
        updatedAt: "2026-11-20T00:00:00.000Z",
      },
    ];

    const kpi = computeExpensesKpiSummary({
      scopedGroups: [GROUPS[0]],
      balances,
      debts,
      cycleSummaries,
      prevCycleSummaries,
      currentUserId: "u-alex",
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-11",
      effectiveDisplayCurrency: "USD",
      personalShareCapCents: 100000,
    });

    expect(kpi.totalGroupExpensesCents).toBe(42000);
    expect(kpi.previousCycleExpensesCents).toBe(30000);
    expect(kpi.momDeltaPercent).toBe(40);
    expect(kpi.transactionCount).toBe(2);
    expect(kpi.activeMemberCount).toBe(3);
    expect(kpi.personalShareCents).toBe(14000);
    expect(kpi.personalShareCapCents).toBe(100000);
    expect(kpi.personalCapPercent).toBeCloseTo(14, 5);
    expect(kpi.nextSettlementDateIso).toBe("2026-12-01");
    expect(kpi.nextSettlementDateLabel).toBe("Dec 1, 2026");
    expect(kpi.categoryTotals).toEqual([
      { category: "Utilities", amountCents: 24000, transactionCount: 1 },
      { category: "Groceries & Food", amountCents: 18000, transactionCount: 1 },
    ]);
  });

  it("matches category quick-filter buckets", () => {
    expect(matchesExpenseCategory("Groceries & Food", "Groceries")).toBe(true);
    expect(matchesExpenseCategory("Housing & Utilities", "Utilities")).toBe(true);
    expect(matchesExpenseCategory("Dining & Social", "Dining")).toBe(true);
    expect(matchesExpenseCategory("Travel & Fuel", "Travel")).toBe(true);
    expect(matchesExpenseCategory("Entertainment", "Travel")).toBe(false);
  });

  it("escapes CSV cells against formula injection and formats amounts cleanly", () => {
    const csv = serializeExpensesReportCsv([
      {
        id: "exp-1",
        groupName: "Apt 4B Roommates",
        expenseDate: "2026-11-20T12:00:00.000Z",
        description: "=SUM(A1:A2), Trader Joe's",
        category: "Groceries & Food",
        payer: { fullName: "Alex Rivera" },
        amountCents: 18000,
        currency: "USD",
        splitMethod: "EQUAL",
        isLocked: false,
      },
    ]);
    expect(csv).toContain("\"'=SUM(A1:A2), Trader Joe's\"");
    expect(csv).toContain(",180.00,USD,");
  });
});

describe("GET /api/search", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
    getUserMock.mockReset();

    activeDb = {
      group_members: [
        {
          group_id: "grp-apt4b",
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-01T00:00:00.000Z",
        },
        {
          group_id: "grp-tahoe",
          user_id: "u-alex",
          role: "ADMIN",
          status: "ACTIVE",
          share_percentage: 50,
          joined_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      groups: [
        {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          base_currency: "USD",
          status: "ACTIVE",
          billing_cycle_anchor_day: 1,
          created_at: "2026-10-01T00:00:00.000Z",
        },
        {
          id: "grp-tahoe",
          name: "Tahoe Ski Trip",
          slug: "tahoe-ski",
          base_currency: "USD",
          status: "ACTIVE",
          billing_cycle_anchor_day: 15,
          created_at: "2026-10-02T00:00:00.000Z",
        },
      ],
      expenses: [
        {
          id: "exp-1",
          group_id: "grp-apt4b",
          description: "Trader Joe's Weekly Groceries",
          category: "Groceries & Food",
          amount_cents: 18420,
          currency: "USD",
          expense_date: "2026-11-20T12:00:00.000Z",
          deleted_at: null,
        },
        {
          id: "exp-2",
          group_id: "grp-tahoe",
          description: "Tahoe Lift Passes",
          category: "Entertainment",
          amount_cents: 32000,
          currency: "USD",
          expense_date: "2026-11-10T12:00:00.000Z",
          deleted_at: null,
        },
      ],
    };
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnonKey === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnonKey;
  });

  it("returns 401 when unauthenticated", async () => {
    getUserMock.mockResolvedValueOnce({ data: { user: null }, error: null });
    const res = await app.request("http://localhost:3000/api/search?q=tahoe");
    expect(res.status).toBe(401);
  });

  it("returns matching groups and expenses with computed billing cycleSlug", async () => {
    getUserMock.mockResolvedValueOnce({
      data: { user: { id: "u-alex", email: "alex@example.com" } },
      error: null,
    });

    const res = await app.request("http://localhost:3000/api/search?q=tahoe");
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: {
        groups: Array<{ id: string }>;
        expenses: Array<{
          id: string;
          groupId: string;
          groupName: string;
          description: string;
          amountCents: number;
          currency: string;
          cycleSlug: string;
        }>;
      };
    };

    expect(json.data.groups).toHaveLength(1);
    expect(json.data.groups[0].id).toBe("grp-tahoe");

    expect(json.data.expenses).toHaveLength(1);
    expect(json.data.expenses[0]).toMatchObject({
      id: "exp-2",
      groupId: "grp-tahoe",
      groupName: "Tahoe Ski Trip",
      description: "Tahoe Lift Passes",
      amountCents: 32000,
      currency: "USD",
      cycleSlug: "2026-10",
    });
  });
});

describe("Issue #117 — Display Currency FX rollup & KPI arithmetic", () => {
  it("converts minor units deterministically across 2-digit and 0-digit currencies without float drift", () => {
    expect(convertMinorUnitsToCurrency(10000, "USD", "USD")).toBe(10000);
    expect(convertMinorUnitsToCurrency(0, "EUR", "USD")).toBe(0);
    expect(convertMinorUnitsToCurrency(10000, "EUR", "USD", { EUR: 1.1 })).toBe(11000);
    expect(convertMinorUnitsToCurrency(-5000, "EUR", "USD", { EUR: 1.1 })).toBe(-5500);
    expect(convertMinorUnitsToCurrency(15000, "JPY", "USD", { JPY: 0.006667 })).toBe(10001);
    expect(convertMinorUnitsToCurrency(10000, "USD", "JPY", { USD: 150 })).toBe(15000);
    expect(getFallbackFxRate("USD", "USD")).toBe(1);
    expect(getFallbackFxRate("EUR", "USD")).toBeGreaterThan(0);
  });

  it("rolls up All Groups KPIs into User.display_currency and keeps single-group strictly in Group.base_currency", () => {
    const multiCurrencyGroups: LedgerGroupSummary[] = [
      { ...GROUPS[0], id: "grp-usd", name: "Apartment 4B Shared", baseCurrency: "USD", operationalBudgetCents: 200000 },
      { ...GROUPS[1], id: "grp-eur", name: "Lisbon Retreat", baseCurrency: "EUR", operationalBudgetCents: 100000, cycleResetDay: 10, billingCycleAnchorDay: 10 },
    ];
    const cycleSummaries: GroupCycleSummaryResource[] = [
      {
        id: "gcs-usd-nov",
        groupId: "grp-usd",
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "USD",
        totalExpensesCents: 30000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [{ category: "Groceries & Food", amountCents: 30000, transactionCount: 1 }],
        memberTotals: [{ userId: "u-alex", paidCents: 30000, shareCents: 10000 }],
        updatedAt: "2026-11-12T12:00:00.000Z",
      },
      {
        id: "gcs-eur-nov",
        groupId: "grp-eur",
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "EUR",
        totalExpensesCents: 20000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [{ category: "Travel & Fuel", amountCents: 20000, transactionCount: 1 }],
        memberTotals: [{ userId: "u-alex", paidCents: 0, shareCents: 10000 }],
        updatedAt: "2026-11-15T12:00:00.000Z",
      },
    ];
    const prevCycleSummaries: GroupCycleSummaryResource[] = [
      {
        id: "gcs-usd-oct",
        groupId: "grp-usd",
        billingCycleId: null,
        cycleSlug: "2026-10",
        currency: "USD",
        totalExpensesCents: 40000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [{ category: "Groceries & Food", amountCents: 40000, transactionCount: 1 }],
        memberTotals: [{ userId: "u-alex", paidCents: 40000, shareCents: 20000 }],
        updatedAt: "2026-10-10T12:00:00.000Z",
      },
    ];
    const debts: GroupDebtResource[] = [
      {
        id: "d-usd",
        groupId: "grp-usd",
        payerId: "u-elena",
        payer: USERS["u-elena"],
        recipientId: "u-alex",
        recipient: USERS["u-alex"],
        amountCents: 40000,
        currency: "USD",
        updatedAt: "2026-11-12T12:00:00.000Z",
      },
      {
        id: "d-eur",
        groupId: "grp-eur",
        payerId: "u-alex",
        payer: USERS["u-alex"],
        recipientId: "u-elena",
        recipient: USERS["u-elena"],
        amountCents: 10000,
        currency: "EUR",
        updatedAt: "2026-11-15T12:00:00.000Z",
      },
    ];

    const allGroupsKpi = computeExpensesKpiSummary({
      scopedGroups: multiCurrencyGroups,
      balances: [],
      debts,
      cycleSummaries,
      prevCycleSummaries,
      currentUserId: "u-alex",
      activeGroupId: "all",
      cycleSlug: "2026-11",
      effectiveDisplayCurrency: "USD",
      fxRatesToTarget: { EUR: 1.1 },
    });

    expect(allGroupsKpi.displayCurrency).toBe("USD");
    expect(allGroupsKpi.isFxRolledUp).toBe(true);
    expect(allGroupsKpi.totalGroupExpensesCents).toBe(52000);
    expect(allGroupsKpi.momDeltaPercent).toBe(30);
    expect(allGroupsKpi.personalShareCents).toBe(21000);
    expect(allGroupsKpi.owedToYouCents).toBe(40000);
    expect(allGroupsKpi.youOweCents).toBe(11000);
    expect(allGroupsKpi.netSettlementCents).toBe(29000);

    const eurGroupKpi = computeExpensesKpiSummary({
      scopedGroups: [multiCurrencyGroups[1]],
      balances: [],
      debts: [debts[1]],
      cycleSummaries: [cycleSummaries[1]],
      prevCycleSummaries: [],
      currentUserId: "u-alex",
      activeGroupId: "grp-eur",
      cycleSlug: "2026-11",
      effectiveDisplayCurrency: "USD",
      fxRatesToTarget: { EUR: 1.1 },
    });

    expect(eurGroupKpi.displayCurrency).toBe("EUR");
    expect(eurGroupKpi.isFxRolledUp).toBe(false);
    expect(eurGroupKpi.totalGroupExpensesCents).toBe(20000);
    expect(eurGroupKpi.personalShareCents).toBe(10000);
    expect(eurGroupKpi.youOweCents).toBe(10000);
    expect(eurGroupKpi.netSettlementCents).toBe(-10000);
  });
});
