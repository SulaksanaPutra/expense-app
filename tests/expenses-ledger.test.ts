import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computeExpensesKpiSummary,
  computePerGroupDebtEdges,
  evaluateExpenseLockAndSettlement,
  filterAndSortExpenses,
  getCycleSlugForDate,
  getNextGroupSettlementDate,
  matchesExpenseCategory,
  type ExpenseLockEvaluation,
  type LedgerBillingCycleInput,
  type LedgerGroupInfo,
} from "@/services/engines/expense-ledger";
import type { Expense, Settlement } from "@/types";
import { serializeExpensesReportCsv } from "@/utils/export";
import { convertMinorUnitsToCurrency, getFallbackFxRate } from "@/utils/money";

const getUserMock = vi.fn();

interface InMemorySearchDb {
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
      if (table === "groups") return makeTable(db.groups);
      return makeTable(db.expenses);
    },
  };
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => createInMemorySupabase(activeDb)),
}));

import { app } from "@/app/api/[[...route]]/route";

const GROUPS: LedgerGroupInfo[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    base_currency: "USD",
    operational_budget_cents: 450000,
    billing_cycle_anchor_day: 1,
    cycle_reset_day: 1,
    auto_settle_on_reset: true,
    members: [
      { user_id: "u-alex", name: "Alex Rivera", status: "ACTIVE" },
      { user_id: "u-elena", name: "Elena Rostova", status: "ACTIVE" },
      { user_id: "u-marcus", name: "Marcus Vance", status: "ACTIVE" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    base_currency: "USD",
    operational_budget_cents: null,
    billing_cycle_anchor_day: 15,
    cycle_reset_day: 15,
    auto_settle_on_reset: true,
    members: [
      { user_id: "u-alex", name: "Alex Rivera", status: "ACTIVE" },
      { user_id: "u-elena", name: "Elena Rostova", status: "ACTIVE" },
    ],
  },
];

const ANCHOR_DAY_BY_GROUP = new Map<string, number>(
  GROUPS.map((g) => [g.id, g.billing_cycle_anchor_day]),
);

const SAMPLE_EXPENSES: Expense[] = [
  {
    id: "exp-1",
    group_id: "grp-apt4b",
    created_by: "u-alex",
    paid_by: "u-alex",
    description: "Trader Joe's Groceries",
    category: "Groceries & Food",
    expense_date: "2026-11-20T12:00:00.000Z",
    amount_cents: 18000,
    currency: "USD",
    split_method: "EQUAL",
    split_breakdown: [
      { user_id: "u-alex", share_cents: 6000 },
      { user_id: "u-elena", share_cents: 6000 },
      { user_id: "u-marcus", share_cents: 6000 },
    ],
    receipt_url: null,
    adjustment_for_expense_id: null,
    is_locked: false,
    deleted_at: null,
    created_at: "2026-11-20T12:00:00.000Z",
    updated_at: "2026-11-20T12:00:00.000Z",
  },
  {
    id: "exp-2",
    group_id: "grp-apt4b",
    created_by: "u-marcus",
    paid_by: "u-marcus",
    description: "ConEd Electric Bill",
    category: "Utilities",
    expense_date: "2026-11-18T12:00:00.000Z",
    amount_cents: 24000,
    currency: "USD",
    split_method: "EQUAL",
    split_breakdown: [
      { user_id: "u-alex", share_cents: 8000 },
      { user_id: "u-elena", share_cents: 8000 },
      { user_id: "u-marcus", share_cents: 8000 },
    ],
    receipt_url: null,
    adjustment_for_expense_id: null,
    is_locked: false,
    deleted_at: null,
    created_at: "2026-11-18T12:00:00.000Z",
    updated_at: "2026-11-18T12:00:00.000Z",
  },
  {
    id: "exp-3",
    group_id: "grp-tahoe",
    created_by: "u-elena",
    paid_by: "u-elena",
    description: "Cabin Lift Tickets",
    category: "Entertainment",
    expense_date: "2026-11-16T12:00:00.000Z",
    amount_cents: 30000,
    currency: "USD",
    split_method: "EQUAL",
    split_breakdown: [
      { user_id: "u-alex", share_cents: 15000 },
      { user_id: "u-elena", share_cents: 15000 },
    ],
    receipt_url: null,
    adjustment_for_expense_id: null,
    is_locked: false,
    deleted_at: null,
    created_at: "2026-11-16T12:00:00.000Z",
    updated_at: "2026-11-16T12:00:00.000Z",
  },
  {
    id: "exp-prev",
    group_id: "grp-apt4b",
    created_by: "u-alex",
    paid_by: "u-alex",
    description: "October Groceries",
    category: "Groceries & Food",
    expense_date: "2026-10-10T12:00:00.000Z",
    amount_cents: 30000,
    currency: "USD",
    split_method: "EQUAL",
    split_breakdown: [
      { user_id: "u-alex", share_cents: 10000 },
      { user_id: "u-elena", share_cents: 10000 },
      { user_id: "u-marcus", share_cents: 10000 },
    ],
    receipt_url: null,
    adjustment_for_expense_id: null,
    is_locked: true,
    deleted_at: null,
    created_at: "2026-10-10T12:00:00.000Z",
    updated_at: "2026-10-10T12:00:00.000Z",
  },
];

describe("Expenses Ledger Calculations, Filtering & Sorting", () => {
  it("filters accurately by group, cycle, ownership, search query, category, and sort order", () => {
    const novAll = filterAndSortExpenses({
      expenses: SAMPLE_EXPENSES,
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      ownership: "all",
      searchQuery: "",
      category: "all",
      sortBy: "date-desc",
    });
    expect(novAll.map((e) => e.id)).toEqual(["exp-1", "exp-2", "exp-3"]);

    const apt4bOnly = filterAndSortExpenses({
      expenses: SAMPLE_EXPENSES,
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      ownership: "all",
      searchQuery: "",
      category: "all",
      sortBy: "amount-desc",
    });
    expect(apt4bOnly.map((e) => e.id)).toEqual(["exp-2", "exp-1"]);

    const paidByMe = filterAndSortExpenses({
      expenses: SAMPLE_EXPENSES,
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      ownership: "paid-by-me",
      searchQuery: "",
      category: "all",
      sortBy: "date-desc",
    });
    expect(paidByMe.map((e) => e.id)).toEqual(["exp-1"]);

    const splitWithMe = filterAndSortExpenses({
      expenses: SAMPLE_EXPENSES,
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      ownership: "split-with-me",
      searchQuery: "",
      category: "all",
      sortBy: "share-desc",
    });
    expect(splitWithMe.map((e) => e.id)).toEqual(["exp-3", "exp-2"]);

    const searchUtilities = filterAndSortExpenses({
      expenses: SAMPLE_EXPENSES,
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      ownership: "all",
      searchQuery: "coned",
      category: "Utilities",
      sortBy: "date-asc",
    });
    expect(searchUtilities.map((e) => e.id)).toEqual(["exp-2"]);

    const octOnly = filterAndSortExpenses({
      expenses: SAMPLE_EXPENSES,
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-10",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      ownership: "all",
      searchQuery: "",
      category: "all",
      sortBy: "date-desc",
    });
    expect(octOnly.map((e) => e.id)).toEqual(["exp-prev"]);
  });

  it("computes KPI metrics, personal share cap progress, MoM delta, and next settlement date", () => {
    const kpi = computeExpensesKpiSummary({
      expenses: SAMPLE_EXPENSES,
      groups: GROUPS,
      settlements: [],
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      userBaseCurrency: "USD",
      personalShareCapCents: 100000,
      referenceDate: new Date("2026-11-20T00:00:00.000Z"),
    });

    expect(kpi.totalGroupExpensesCents).toBe(42000);
    expect(kpi.previousCycleExpensesCents).toBe(30000);
    expect(kpi.momDeltaPercent).toBe(40);
    expect(kpi.transactionCount).toBe(2);
    expect(kpi.activeMemberCount).toBe(3);

    expect(kpi.personalShareCents).toBe(14000);
    expect(kpi.personalShareCapCents).toBe(100000);
    expect(kpi.personalCapPercent).toBe(14);
    expect(kpi.nextSettlementDateIso).toBe("2026-12-01");
    expect(kpi.nextSettlementDateLabel).toBe("Dec 1, 2026");

    expect(kpi.categoryTotals).toEqual([
      { category: "Utilities", amountCents: 24000, count: 1 },
      { category: "Groceries & Food", amountCents: 18000, count: 1 },
    ]);
  });

  it("computes cycle-anchor settlement dates and cycle slugs accurately", () => {
    expect(getCycleSlugForDate("2026-11-10T12:00:00.000Z", 15)).toBe("2026-10");
    expect(getCycleSlugForDate("2026-11-15T12:00:00.000Z", 15)).toBe("2026-11");
    expect(
      getNextGroupSettlementDate(15, new Date("2026-11-10T00:00:00.000Z")),
    ).toEqual({ isoDate: "2026-11-15", label: "Nov 15, 2026" });
    expect(
      getNextGroupSettlementDate(15, new Date("2026-11-15T00:00:00.000Z")),
    ).toEqual({ isoDate: "2026-12-15", label: "Dec 15, 2026" });
  });

  it("evaluates hybrid Cycle Close + Pairwise Settlement Watermark locking and per-group debt simplification", () => {
    const billingCycles: LedgerBillingCycleInput[] = [
      {
        group_id: "grp-apt4b",
        period_start: "2026-10-01",
        period_end: "2026-10-31",
        status: "CLOSED",
      },
    ];
    const settlements: Settlement[] = [
      {
        id: "set-1",
        group_id: "grp-apt4b",
        payer_id: "u-alex",
        recipient_id: "u-marcus",
        amount_cents: 2000,
        currency: "USD",
        payment_rail: "VENMO",
        settlement_handle_id: null,
        status: "CONFIRMED",
        confirmed_by: "u-marcus",
        confirmed_at: "2026-11-19T00:00:00.000Z",
        settled_at: "2026-11-19T00:00:00.000Z",
      },
    ];

    const exp2Lock = evaluateExpenseLockAndSettlement({
      expense: SAMPLE_EXPENSES[1],
      currentUserId: "u-alex",
      billingCycles,
      settlements,
    });
    expect(exp2Lock.isLocked).toBe(true);
    expect(exp2Lock.isSettledByWatermark).toBe(true);

    const exp1Lock = evaluateExpenseLockAndSettlement({
      expense: SAMPLE_EXPENSES[0],
      currentUserId: "u-alex",
      billingCycles,
      settlements,
    });
    expect(exp1Lock.isLocked).toBe(false);

    const edges = computePerGroupDebtEdges({
      group: {
        id: GROUPS[0].id,
        name: GROUPS[0].name,
        base_currency: GROUPS[0].base_currency,
        members: GROUPS[0].members.map((m) => ({ userId: m.user_id, name: m.name })),
      },
      expenses: SAMPLE_EXPENSES,
      settlements,
      simplify: true,
    });
    expect(edges).toEqual([
      expect.objectContaining({
        payerId: "u-elena",
        recipientId: "u-alex",
        amountCents: 24000,
      }),
      expect.objectContaining({
        payerId: "u-marcus",
        recipientId: "u-alex",
        amountCents: 2000,
      }),
    ]);
  });

  it("filters by ownership, status (settled/pending), and category quick-filter buckets", () => {
    const lockByExpenseId = new Map<string, ExpenseLockEvaluation>([
      [
        "exp-1",
        {
          isCycleClosed: false,
          isSettledByWatermark: false,
          isLocked: false,
          isSettledForUser: true,
        },
      ],
      [
        "exp-2",
        {
          isCycleClosed: false,
          isSettledByWatermark: false,
          isLocked: false,
          isSettledForUser: false,
        },
      ],
      [
        "exp-3",
        {
          isCycleClosed: false,
          isSettledByWatermark: false,
          isLocked: false,
          isSettledForUser: false,
        },
      ],
    ]);

    const withTravelCategory: Expense[] = [
      SAMPLE_EXPENSES[0],
      SAMPLE_EXPENSES[1],
      { ...SAMPLE_EXPENSES[2], category: "Travel & Fuel" },
    ];

    expect(matchesExpenseCategory("Groceries & Food", "Groceries")).toBe(true);
    expect(matchesExpenseCategory("Housing & Utilities", "Utilities")).toBe(true);
    expect(matchesExpenseCategory("Dining & Social", "Dining")).toBe(true);
    expect(matchesExpenseCategory("Travel & Fuel", "Travel")).toBe(true);
    expect(matchesExpenseCategory("Entertainment", "Travel")).toBe(false);

    const settledOnly = filterAndSortExpenses({
      expenses: withTravelCategory,
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      lockByExpenseId,
      ownership: "all",
      status: "settled",
      searchQuery: "",
      category: "all",
      sortBy: "date-desc",
    });
    expect(settledOnly.map((e) => e.id)).toEqual(["exp-1"]);

    const pendingTravel = filterAndSortExpenses({
      expenses: withTravelCategory,
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      anchorDayByGroup: ANCHOR_DAY_BY_GROUP,
      lockByExpenseId,
      ownership: "split-with-me",
      status: "pending",
      searchQuery: "",
      category: "Travel",
      sortBy: "date-desc",
    });
    expect(pendingTravel.map((e) => e.id)).toEqual(["exp-3"]);

    const kpi = computeExpensesKpiSummary({
      expenses: withTravelCategory,
      groups: GROUPS,
      settlements: [],
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      userBaseCurrency: "USD",
      personalShareCapCents: 100000,
      lockByExpenseId,
    });
    expect(kpi.personalShareOfTotalPercent).toBe(33.3);
    expect(kpi.pendingItemsCount).toBe(1);
    expect(kpi.pendingPeerCount).toBe(1);
  });

  it("escapes CSV cells against formula injection and formats amounts cleanly", () => {
    const csv = serializeExpensesReportCsv([
      {
        id: "exp-1",
        groupName: "Apt 4B Roommates",
        expenseDate: "2026-11-20T12:00:00.000Z",
        description: "=SUM(A1:A2), Trader Joe's",
        category: "Groceries & Food",
        payerName: "Alex Rivera",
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

describe("Issue #117 — Display Currency FX rollup & Dashboard KPI arithmetic", () => {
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

  it("rolls up All Groups KPIs and Category Breakdown into User.display_currency without mutating group ledgers, and keeps single-group strictly in Group.base_currency", () => {
    const multiCurrencyGroups: LedgerGroupInfo[] = [
      {
        ...GROUPS[0],
        id: "grp-usd",
        name: "Apartment 4B Shared",
        base_currency: "USD",
        operational_budget_cents: 200000,
        cycle_reset_day: 1,
        auto_settle_on_reset: true,
        billing_cycle_anchor_day: 1,
      },
      {
        ...GROUPS[1],
        id: "grp-eur",
        name: "Lisbon Retreat",
        base_currency: "EUR",
        operational_budget_cents: 100000,
        cycle_reset_day: 10,
        auto_settle_on_reset: true,
        billing_cycle_anchor_day: 1,
      },
    ];

    const multiCurrencyExpenses: Expense[] = [
      {
        ...SAMPLE_EXPENSES[0],
        id: "exp-usd-nov",
        group_id: "grp-usd",
        paid_by: "u-alex",
        category: "Groceries & Food",
        expense_date: "2026-11-12T12:00:00.000Z",
        amount_cents: 30000,
        currency: "USD",
        split_breakdown: [
          { user_id: "u-alex", share_cents: 10000 },
          { user_id: "u-elena", share_cents: 10000 },
          { user_id: "u-marcus", share_cents: 10000 },
        ],
      },
      {
        ...SAMPLE_EXPENSES[2],
        id: "exp-eur-nov",
        group_id: "grp-eur",
        paid_by: "u-elena",
        category: "Travel & Fuel",
        expense_date: "2026-11-15T12:00:00.000Z",
        amount_cents: 20000,
        currency: "EUR",
        split_breakdown: [
          { user_id: "u-alex", share_cents: 10000 },
          { user_id: "u-elena", share_cents: 10000 },
        ],
      },
      {
        ...SAMPLE_EXPENSES[3],
        id: "exp-usd-oct",
        group_id: "grp-usd",
        paid_by: "u-alex",
        category: "Groceries & Food",
        expense_date: "2026-10-10T12:00:00.000Z",
        amount_cents: 40000,
        currency: "USD",
        split_breakdown: [
          { user_id: "u-alex", share_cents: 20000 },
          { user_id: "u-elena", share_cents: 20000 },
        ],
      },
    ];

    const frozenEurExpenseSnapshot = JSON.stringify(multiCurrencyExpenses[1]);

    const allGroupsKpi = computeExpensesKpiSummary({
      expenses: multiCurrencyExpenses,
      groups: multiCurrencyGroups,
      settlements: [],
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      userBaseCurrency: "USD",
      personalShareCapCents: null,
      fxRates: { EUR: 1.1 },
      referenceDate: new Date("2026-11-20T00:00:00.000Z"),
    });

    expect(allGroupsKpi.displayCurrency).toBe("USD");
    expect(allGroupsKpi.isFxRolledUp).toBe(true);
    expect(allGroupsKpi.totalGroupExpensesCents).toBe(52000);
    expect(allGroupsKpi.momDeltaPercent).toBe(30);
    expect(allGroupsKpi.personalShareCents).toBe(21000);
    expect(allGroupsKpi.operationalBudgetCents).toBe(310000);
    expect(allGroupsKpi.budgetUtilizationPercent).toBe(16.8);
    expect(allGroupsKpi.owedToYouCents).toBe(40000);
    expect(allGroupsKpi.youOweCents).toBe(11000);
    expect(allGroupsKpi.youOweCount).toBe(1);
    expect(allGroupsKpi.youOwePeerCount).toBe(1);
    expect(allGroupsKpi.netSettlementCents).toBe(29000);
    expect(allGroupsKpi.nextSettlementDateLabel).toBe("Dec 1, 2026");
    expect(allGroupsKpi.categoryTotals).toEqual([
      { category: "Groceries & Food", amountCents: 30000, count: 1 },
      { category: "Travel & Fuel", amountCents: 22000, count: 1 },
    ]);

    expect(JSON.stringify(multiCurrencyExpenses[1])).toBe(frozenEurExpenseSnapshot);

    const eurGroupKpi = computeExpensesKpiSummary({
      expenses: multiCurrencyExpenses,
      groups: multiCurrencyGroups,
      settlements: [],
      activeGroupId: "grp-eur",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      userBaseCurrency: "USD",
      personalShareCapCents: null,
      fxRates: { EUR: 1.1 },
      referenceDate: new Date("2026-11-20T00:00:00.000Z"),
    });

    expect(eurGroupKpi.displayCurrency).toBe("EUR");
    expect(eurGroupKpi.isFxRolledUp).toBe(false);
    expect(eurGroupKpi.totalGroupExpensesCents).toBe(20000);
    expect(eurGroupKpi.personalShareCents).toBe(10000);
    expect(eurGroupKpi.youOweCents).toBe(10000);
    expect(eurGroupKpi.netSettlementCents).toBe(-10000);
    expect(eurGroupKpi.operationalBudgetCents).toBe(100000);
    expect(eurGroupKpi.budgetUtilizationPercent).toBe(20);
    expect(eurGroupKpi.nextSettlementDateLabel).toBe("Dec 10, 2026");
    expect(eurGroupKpi.categoryTotals).toEqual([
      { category: "Travel & Fuel", amountCents: 20000, count: 1 },
    ]);
  });
});
