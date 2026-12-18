import { describe, expect, it } from "vitest";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";
import { matchesExpenseCategory } from "@/app/(app)/expenses/utils/expenses-helpers";
import { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { UserResource } from "@/dto/users";
import { serializeExpensesReportCsv } from "@/utils/export";
import { convertMinorUnitsToCurrency } from "@/utils/money";

const USERS: Record<string, UserResource> = {
  "u-alex": {
    id: "u-alex",
    fullName: "Alex Rivera",
    email: "alex@example.com",
    avatarUrl: null,
  },
  "u-elena": {
    id: "u-elena",
    fullName: "Elena Rostova",
    email: "elena@example.com",
    avatarUrl: null,
  },
  "u-marcus": {
    id: "u-marcus",
    fullName: "Marcus Vance",
    email: "marcus@example.com",
    avatarUrl: null,
  },
};

const GROUPS: ExpensesClientProps["initialGroups"][number][] = [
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
          {
            category: "Groceries & Food",
            amountCents: 18000,
            transactionCount: 1,
          },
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
          {
            category: "Groceries & Food",
            amountCents: 30000,
            transactionCount: 1,
          },
        ],
        memberTotals: [
          { userId: "u-alex", paidCents: 30000, shareCents: 10000 },
        ],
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
    expect(matchesExpenseCategory("Housing & Utilities", "Utilities")).toBe(
      true,
    );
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

describe("Issue #117 — Display Currency FX rollup & KPI arithmetic", () => {
  it("converts minor units deterministically across 2-digit and 0-digit currencies without float drift", () => {
    expect(convertMinorUnitsToCurrency(10000, "USD", "USD")).toBe(10000);
    expect(convertMinorUnitsToCurrency(0, "EUR", "USD")).toBe(0);
    expect(convertMinorUnitsToCurrency(10000, "EUR", "USD", { EUR: 1.1 })).toBe(
      11000,
    );
    expect(convertMinorUnitsToCurrency(-5000, "EUR", "USD", { EUR: 1.1 })).toBe(
      -5500,
    );
    expect(
      convertMinorUnitsToCurrency(15000, "JPY", "USD", { JPY: 0.006667 }),
    ).toBe(10001);
    expect(convertMinorUnitsToCurrency(10000, "USD", "JPY", { USD: 150 })).toBe(
      15000,
    );
    expect(convertMinorUnitsToCurrency(10000, "EUR", "USD")).toBeGreaterThan(0);
    expect(
      convertMinorUnitsToCurrency(10000, "EUR", "USD", {}),
    ).toBeGreaterThan(0);
  });

  it("rolls up All Groups KPIs into User.display_currency and keeps single-group strictly in Group.base_currency", () => {
    const multiCurrencyGroups: ExpensesClientProps["initialGroups"][number][] =
      [
        {
          ...GROUPS[0],
          id: "grp-usd",
          name: "Apartment 4B Shared",
          baseCurrency: "USD",
          operationalBudgetCents: 200000,
        },
        {
          ...GROUPS[1],
          id: "grp-eur",
          name: "Lisbon Retreat",
          baseCurrency: "EUR",
          operationalBudgetCents: 100000,
          cycleResetDay: 10,
          billingCycleAnchorDay: 10,
        },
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
        categoryTotals: [
          {
            category: "Groceries & Food",
            amountCents: 30000,
            transactionCount: 1,
          },
        ],
        memberTotals: [
          { userId: "u-alex", paidCents: 30000, shareCents: 10000 },
        ],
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
        categoryTotals: [
          {
            category: "Travel & Fuel",
            amountCents: 20000,
            transactionCount: 1,
          },
        ],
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
        categoryTotals: [
          {
            category: "Groceries & Food",
            amountCents: 40000,
            transactionCount: 1,
          },
        ],
        memberTotals: [
          { userId: "u-alex", paidCents: 40000, shareCents: 20000 },
        ],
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
