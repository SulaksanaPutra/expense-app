import { describe, expect, it } from "vitest";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { UserResource } from "@/dto/users";
import {
  computeDashboardKpiSummary,
  createEmptyKpiSummary as createEmptyDashboardKpiSummary,
  formatCycleRangePill,
  formatShortCycleLabel,
  getBillingCycleDateRange,
  getBillingCycleWindow,
  getUserShareCents as getDashboardUserShareCents,
  isBillingCycleClosedForWindow as isDashboardBillingCycleClosedForWindow,
  stepCycleSlugSafe as stepDashboardCycleSlugSafe,
} from "@/app/(app)/dashboard/utils/dashboard-rollup";
import {
  computeExpensesKpiSummary,
  createEmptyKpiSummary as createEmptyExpensesKpiSummary,
  getExpensePermissions,
  getUserShareCents as getExpensesUserShareCents,
  isBillingCycleClosedForWindow as isExpensesBillingCycleClosedForWindow,
  isGroupSettledForUser,
  matchesExpenseCategory,
  parseCategoryParam,
  parseOwnershipParam,
  parsePageParam,
  parseSortParam,
  parseStatusParam,
  stepCycleSlugSafe as stepExpensesCycleSlugSafe,
} from "@/app/(app)/expenses/utils/expenses-rollup";
import {
  convertMinorUnitsToCurrency,
  formatMinorUnits,
  formatMinorUnitsDecimal,
  getCurrencyMinorDigits,
  getCurrencySymbol,
  isValidCurrencyCode,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";

interface TestScopedGroup {
  id: string;
  name: string;
  slug: string;
  status: GroupResource["status"];
  baseCurrency: string;
  splitMode: GroupResource["splitMode"];
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay: number;
  currentUserRole: GroupMemberResource["role"] | null;
  currentUserStatus?: GroupMemberResource["status"] | null;
  members: Array<{
    userId: string;
    fullName: string;
    status: GroupMemberResource["status"];
  }>;
}

function makeUser(id: string, fullName: string): UserResource {
  return {
    id,
    fullName,
    email: `${id}@example.com`,
    avatarUrl: null,
  };
}

function makeGroup(overrides: Partial<TestScopedGroup> = {}): TestScopedGroup {
  return {
    id: "g1",
    name: "Household",
    slug: "household",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 100_000,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    currentUserRole: "MEMBER",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u1", fullName: "Alice", status: "ACTIVE" },
      { userId: "u2", fullName: "Bob", status: "ACTIVE" },
    ],
    ...overrides,
  };
}

function makeSummary(
  overrides: Partial<GroupCycleSummaryResource> = {},
): GroupCycleSummaryResource {
  return {
    id: "sum-1",
    groupId: "g1",
    billingCycleId: null,
    cycleSlug: "2026-12",
    currency: "USD",
    totalExpensesCents: 0,
    totalSettledCents: 0,
    transactionCount: 0,
    categoryTotals: [],
    memberTotals: [],
    updatedAt: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

function makeBalance(
  overrides: Partial<GroupBalanceResource> = {},
): GroupBalanceResource {
  const userId = overrides.userId ?? "u1";
  return {
    groupId: "g1",
    userId,
    user: makeUser(userId, "User"),
    currency: "USD",
    balanceCents: 0,
    unsettledExpenseCount: 0,
    updatedAt: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

function makeDebt(
  overrides: Partial<GroupDebtResource> = {},
): GroupDebtResource {
  const payerId = overrides.payerId ?? "u1";
  const recipientId = overrides.recipientId ?? "u2";
  return {
    id: "debt-1",
    groupId: "g1",
    payerId,
    payer: makeUser(payerId, "Payer"),
    recipientId,
    recipient: makeUser(recipientId, "Recipient"),
    amountCents: 1_000,
    currency: "USD",
    updatedAt: "2026-12-15T00:00:00.000Z",
    ...overrides,
  };
}

function makeExpense(
  overrides: Partial<ExpenseResource> = {},
): ExpenseResource {
  const paidBy = overrides.paidBy ?? "u2";
  return {
    id: "exp-1",
    groupId: "g1",
    createdBy: "u2",
    paidBy,
    payer: makeUser(paidBy, "Bob"),
    description: "Groceries",
    category: "Groceries",
    expenseDate: "2026-12-10",
    amountCents: 5_000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u1", shareCents: 2_500 },
      { userId: "u2", shareCents: 2_500 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
    ...overrides,
  };
}

describe("money formatting, parsing, and FX conversion edge cases", () => {
  it("validates currency codes strictly and resolves trimmed currency metadata", () => {
    expect(isValidCurrencyCode("USD")).toBe(true);
    expect(isValidCurrencyCode("usd")).toBe(false);
    expect(isValidCurrencyCode(" USD ")).toBe(false);
    expect(isValidCurrencyCode("US")).toBe(false);
    expect(isValidCurrencyCode("USDD")).toBe(false);

    expect(getCurrencyMinorDigits(" jpy ")).toBe(0);
    expect(getCurrencyMinorDigits(" krw ")).toBe(0);
    expect(getCurrencyMinorDigits(" eur ")).toBe(2);
    expect(getCurrencyMinorDigits("KWD")).toBe(3);
    expect(getCurrencyMinorDigits("INVALID")).toBe(2);

    expect(getCurrencySymbol(" jpy ")).toBe("¥");
    expect(getCurrencySymbol(" eur ")).toBe("€");
    expect(getCurrencySymbol("INVALID")).toBe("INVALID");
  });

  it("handles FX conversion rounding symmetrically for negative adjustments and cross-minor-digit currencies", () => {
    // Symmetric half-away-from-zero rounding (92.5 -> 93 and -92.5 -> -93)
    expect(convertMinorUnitsToCurrency(100, "USD", "EUR", { USD: 0.925 })).toBe(
      93,
    );
    expect(
      convertMinorUnitsToCurrency(-100, "USD", "EUR", { USD: 0.925 }),
    ).toBe(-93);

    // Cross-minor-digit: JPY (0 decimals) <-> USD (2 decimals)
    expect(
      convertMinorUnitsToCurrency(1_500, "JPY", "USD", { JPY: 0.0067 }),
    ).toBe(1_005);
    expect(convertMinorUnitsToCurrency(1_005, "USD", "JPY", { USD: 150 })).toBe(
      1_508,
    );
    expect(
      convertMinorUnitsToCurrency(-1_005, "USD", "JPY", { USD: 150 }),
    ).toBe(-1_508);

    // Tiny negative amount rounding to zero normalizes to +0 (never -0)
    expect(
      convertMinorUnitsToCurrency(-1, "IDR", "USD", { IDR: 0.000063 }),
    ).toBe(0);
    expect(convertMinorUnitsToCurrency(-0.5, "USD", "USD")).toBe(0);
    expect(convertMinorUnitsToCurrency(1_234.9, " eur ", "EUR")).toBe(1_234);
  });

  it("guards non-finite amounts, invalid FX rates, and floating-point overflow", () => {
    expect(convertMinorUnitsToCurrency(Number.NaN, "USD", "EUR")).toBe(0);
    expect(
      convertMinorUnitsToCurrency(Number.POSITIVE_INFINITY, "USD", "EUR"),
    ).toBe(0);
    expect(
      convertMinorUnitsToCurrency(Number.NEGATIVE_INFINITY, "USD", "EUR"),
    ).toBe(0);

    // Non-positive or non-finite custom rates fall back to DEFAULT_USD_PER_UNIT (EUR->USD = 1.085)
    expect(convertMinorUnitsToCurrency(1_000, "EUR", "USD", { EUR: 0 })).toBe(
      1_085,
    );
    expect(convertMinorUnitsToCurrency(1_000, "EUR", "USD", { EUR: -2 })).toBe(
      1_085,
    );
    expect(
      convertMinorUnitsToCurrency(1_000, "EUR", "USD", { EUR: Number.NaN }),
    ).toBe(1_085);
    expect(
      convertMinorUnitsToCurrency(1_000, "EUR", "USD", {
        EUR: Number.POSITIVE_INFINITY,
      }),
    ).toBe(1_085);

    // Overflowing conversion returns finite 0 instead of Infinity
    expect(
      convertMinorUnitsToCurrency(1e308, "USD", "EUR", { USD: 1e10 }),
    ).toBe(0);
  });

  it("formats minor units cleanly across signs, BigInt, whitespace-padded currencies, and non-finite inputs", () => {
    expect(formatMinorUnitsDecimal(0, "USD", { showPlus: true })).toBe("0.00");
    expect(formatMinorUnitsDecimal(125, "USD", { showPlus: true })).toBe(
      "+1.25",
    );
    expect(formatMinorUnitsDecimal(-125, "USD")).toBe("-1.25");
    expect(formatMinorUnitsDecimal(-125, "USD", { absolute: true })).toBe(
      "1.25",
    );
    expect(formatMinorUnitsDecimal(500, " jpy ")).toBe("500");
    expect(formatMinorUnitsDecimal(Number.NaN, "USD")).toBe("0.00");
    expect(formatMinorUnitsDecimal(Number.POSITIVE_INFINITY, "USD")).toBe(
      "0.00",
    );

    expect(formatMinorUnits(500, " jpy ")).toBe("¥500");
    expect(formatMinorUnits(-1_500, "JPY")).toBe("-¥1,500");
    expect(formatMinorUnits(1_234, " eur ", { showPlus: true })).toBe(
      "+€12.34",
    );
    expect(formatMinorUnits(250, "BAD1")).toBe("$2.50");
    expect(formatMinorUnits(Number.NEGATIVE_INFINITY, "USD")).toBe("$0.00");

    // BigInt precision beyond Number.MAX_SAFE_INTEGER
    const largeMinorUnits = BigInt("900719925474099312");
    expect(formatMinorUnitsDecimal(largeMinorUnits, "USD")).toBe(
      "9007199254740993.12",
    );
    expect(formatMinorUnits(largeMinorUnits, "USD")).toBe(
      "$9,007,199,254,740,993.12",
    );
  });

  it("parses unsigned and signed currency inputs with strict minor-digit and safe-integer checks", () => {
    expect(parseCurrencyInputToMinorUnits("1,234.56", "USD")).toBe(123_456);
    expect(parseCurrencyInputToMinorUnits("42", "USD")).toBe(4_200);
    expect(parseCurrencyInputToMinorUnits("0.5", "USD")).toBe(50);
    expect(parseCurrencyInputToMinorUnits("1.234", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits(".50", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("500", " jpy ")).toBe(500);
    expect(parseCurrencyInputToMinorUnits("500.5", "JPY")).toBeNull();
    expect(
      parseCurrencyInputToMinorUnits("99999999999999999", "USD"),
    ).toBeNull();

    expect(parseSignedCurrencyInputToMinorUnits("-12.50", "USD")).toBe(-1_250);
    expect(parseSignedCurrencyInputToMinorUnits("+12.50", "USD")).toBe(1_250);
    expect(parseSignedCurrencyInputToMinorUnits("-0.00", "USD")).toBe(0);
    expect(parseSignedCurrencyInputToMinorUnits("--5.00", "USD")).toBeNull();
    expect(parseSignedCurrencyInputToMinorUnits("-", "USD")).toBeNull();
  });
});

describe("dashboard & expenses KPI rollups edge cases", () => {
  it("creates empty KPI summaries and handles completely empty datasets without division by zero", () => {
    const emptyDash = createEmptyDashboardKpiSummary("EUR", "2026-12");
    const emptyExp = createEmptyExpensesKpiSummary("EUR", "2026-12");

    for (const summary of [emptyDash, emptyExp]) {
      expect(summary.displayCurrency).toBe("EUR");
      expect(summary.totalGroupExpensesCents).toBe(0);
      expect(summary.momDeltaPercent).toBeNull();
      expect(summary.personalShareOfTotalPercent).toBe(0);
      expect(summary.operationalBudgetCents).toBeNull();
      expect(summary.budgetUtilizationPercent).toBeNull();
      expect(summary.nextSettlementDateIso).toBe("2027-01-01");
      expect(summary.nextSettlementDateLabel).toBe("Jan 1, 2027");
      expect(summary.categoryTotals).toEqual([]);
    }

    const baseParams = {
      scopedGroups: [],
      balances: [],
      debts: [],
      cycleSummaries: [],
      prevCycleSummaries: [],
      currentUserId: "u1",
      activeGroupId: "all",
      cycleSlug: "2026-12",
      effectiveDisplayCurrency: "USD",
    };

    const dashResult = computeDashboardKpiSummary(baseParams);
    const expResult = computeExpensesKpiSummary(baseParams);

    for (const result of [dashResult, expResult]) {
      expect(result.totalGroupExpensesCents).toBe(0);
      expect(result.momDeltaPercent).toBeNull();
      expect(result.personalShareOfTotalPercent).toBe(0);
      expect(result.personalCapPercent).toBeNull();
      expect(result.operationalBudgetCents).toBeNull();
      expect(result.budgetUtilizationPercent).toBeNull();
      expect(result.activeMemberCount).toBe(0);
      expect(result.netSettlementCents).toBe(0);
    }
  });

  it("rolls up multi-currency groups with FX conversion, deduplicates active members, and ignores out-of-scope records", () => {
    const groupUsd = makeGroup({
      id: "g1",
      baseCurrency: "USD",
      operationalBudgetCents: 100_000,
      members: [
        { userId: "u1", fullName: "Alice", status: "ACTIVE" },
        { userId: "u2", fullName: "Bob", status: "ACTIVE" },
      ],
    });
    const groupEur = makeGroup({
      id: "g2",
      name: "Paris Trip",
      slug: "paris-trip",
      baseCurrency: "EUR",
      operationalBudgetCents: 50_000,
      members: [
        { userId: "u1", fullName: "Alice", status: "ACTIVE" },
        { userId: "u3", fullName: "Cara", status: "FORMER_MEMBER" },
      ],
    });

    const params = {
      scopedGroups: [groupUsd, groupEur],
      balances: [],
      debts: [
        makeDebt({
          id: "d1",
          groupId: "g1",
          payerId: "u1",
          recipientId: "u2",
          amountCents: 3_000,
          currency: "USD",
        }),
        makeDebt({
          id: "d2",
          groupId: "g2",
          payerId: "u2",
          recipientId: "u1",
          amountCents: 1_000,
          currency: "EUR",
        }),
        makeDebt({
          id: "d3",
          groupId: "g-out",
          payerId: "u1",
          recipientId: "u9",
          amountCents: 9_999,
          currency: "USD",
        }),
      ],
      cycleSummaries: [
        makeSummary({
          id: "s1",
          groupId: "g1",
          currency: "USD",
          totalExpensesCents: 50_000,
          transactionCount: 3,
          memberTotals: [
            { userId: "u1", paidCents: 50_000, shareCents: 25_000 },
          ],
          categoryTotals: [
            { category: "Groceries", amountCents: 30_000, transactionCount: 2 },
            { category: "Dining", amountCents: 20_000, transactionCount: 1 },
          ],
        }),
        makeSummary({
          id: "s2",
          groupId: "g2",
          currency: "EUR",
          totalExpensesCents: 20_000,
          transactionCount: 2,
          memberTotals: [{ userId: "u1", paidCents: 0, shareCents: 10_000 }],
          categoryTotals: [
            { category: "Groceries", amountCents: 20_000, transactionCount: 2 },
          ],
        }),
        makeSummary({
          id: "s-out",
          groupId: "g-out",
          currency: "USD",
          totalExpensesCents: 99_999,
          transactionCount: 10,
        }),
      ],
      prevCycleSummaries: [
        makeSummary({
          id: "p1",
          groupId: "g1",
          currency: "USD",
          totalExpensesCents: 40_000,
        }),
        makeSummary({
          id: "p2",
          groupId: "g2",
          currency: "EUR",
          totalExpensesCents: 10_000,
        }),
      ],
      currentUserId: "u1",
      activeGroupId: "all",
      cycleSlug: "2026-12",
      effectiveDisplayCurrency: "usd",
      personalShareCapCents: 72_000,
      fxRatesToTarget: { EUR: 1.1 },
    };

    const dash = computeDashboardKpiSummary(params);
    const exp = computeExpensesKpiSummary(params);

    expect(dash.displayCurrency).toBe("USD");
    expect(dash.hasMixedCurrencies).toBe(true);
    expect(dash.isFxRolledUp).toBe(true);
    expect(dash.totalGroupExpensesCents).toBe(72_000);
    expect(dash.previousCycleExpensesCents).toBe(51_000);
    expect(dash.transactionCount).toBe(5);
    expect(dash.activeMemberCount).toBe(2);
    expect(dash.personalShareCents).toBe(36_000);
    expect(dash.personalShareOfTotalPercent).toBe(50);
    expect(dash.personalCapPercent).toBe(50);
    expect(dash.operationalBudgetCents).toBe(155_000);
    expect(dash.budgetUtilizationPercent).toBeCloseTo(
      (72_000 / 155_000) * 100,
      6,
    );
    expect(dash.youOweCents).toBe(3_000);
    expect(dash.owedToYouCents).toBe(1_100);
    expect(dash.netSettlementCents).toBe(-1_900);
    expect(dash.pendingPeerCount).toBe(1);
    expect(dash.categoryTotals).toEqual([
      { category: "Groceries", amountCents: 52_000, transactionCount: 4 },
      { category: "Dining", amountCents: 20_000, transactionCount: 1 },
    ]);

    // Dashboard preserves exact floating MoM delta; expenses rounds to nearest integer
    expect(dash.momDeltaPercent).toBeCloseTo(
      ((72_000 - 51_000) / 51_000) * 100,
      6,
    );
    expect(exp.momDeltaPercent).toBe(41);
    expect(exp.totalGroupExpensesCents).toBe(72_000);
    expect(exp.operationalBudgetCents).toBe(155_000);
  });

  it("handles negative adjustments safely without division by zero or sign-flipped ratios", () => {
    const group = makeGroup({ id: "g1", operationalBudgetCents: 0 });
    const params = {
      scopedGroups: [group],
      balances: [
        makeBalance({
          groupId: "g1",
          userId: "u1",
          balanceCents: 1_500,
          unsettledExpenseCount: 2,
        }),
      ],
      debts: [],
      cycleSummaries: [
        makeSummary({
          groupId: "g1",
          totalExpensesCents: -5_000,
          transactionCount: 2,
          memberTotals: [{ userId: "u1", paidCents: 0, shareCents: -2_500 }],
        }),
      ],
      prevCycleSummaries: [
        makeSummary({ groupId: "g1", totalExpensesCents: 10_000 }),
      ],
      currentUserId: "u1",
      activeGroupId: "g1",
      cycleSlug: "2026-12",
      effectiveDisplayCurrency: "USD",
      personalShareCapCents: -500,
    };

    const dash = computeDashboardKpiSummary(params);
    const exp = computeExpensesKpiSummary(params);

    for (const res of [dash, exp]) {
      expect(res.totalGroupExpensesCents).toBe(-5_000);
      expect(res.personalShareCents).toBe(-2_500);
      expect(res.personalShareOfTotalPercent).toBe(0);
      expect(res.momDeltaPercent).toBe(-150);
      expect(res.operationalBudgetCents).toBeNull();
      expect(res.budgetUtilizationPercent).toBeNull();
      expect(res.personalCapPercent).toBeNull();
      expect(res.netSettlementCents).toBe(1_500);
      expect(res.pendingItemsCount).toBe(2);
    }

    // Net-negative previous cycle yields null MoM delta
    const negPrevDash = computeDashboardKpiSummary({
      ...params,
      prevCycleSummaries: [
        makeSummary({ groupId: "g1", totalExpensesCents: -3_000 }),
      ],
    });
    expect(negPrevDash.momDeltaPercent).toBeNull();
  });

  it("sanitizes NaN, Infinity, -Infinity, and -0 in both single-group and all-groups modes", () => {
    const corruptGroup = makeGroup({
      id: "g1",
      operationalBudgetCents: Number.POSITIVE_INFINITY,
      cycleResetDay: Number.NaN,
    });

    const corruptParams = {
      scopedGroups: [corruptGroup],
      balances: [
        makeBalance({
          groupId: "g1",
          userId: "u1",
          balanceCents: Number.NaN,
          unsettledExpenseCount: Number.POSITIVE_INFINITY,
        }),
      ],
      debts: [
        makeDebt({
          id: "d-zero",
          groupId: "g1",
          payerId: "u1",
          recipientId: "u2",
          amountCents: 0,
        }),
        makeDebt({
          id: "d-neg",
          groupId: "g1",
          payerId: "u1",
          recipientId: "u3",
          amountCents: -500,
        }),
        makeDebt({
          id: "d-nan",
          groupId: "g1",
          payerId: "u2",
          recipientId: "u1",
          amountCents: Number.NaN,
        }),
        makeDebt({
          id: "d-inf",
          groupId: "g1",
          payerId: "u2",
          recipientId: "u1",
          amountCents: Number.POSITIVE_INFINITY,
        }),
      ],
      cycleSummaries: [
        makeSummary({
          groupId: "g1",
          totalExpensesCents: Number.NaN,
          transactionCount: Number.NaN,
          memberTotals: [{ userId: "u1", paidCents: 0, shareCents: -0.5 }],
          categoryTotals: [
            {
              category: "Misc",
              amountCents: Number.NEGATIVE_INFINITY,
              transactionCount: Number.NaN,
            },
          ],
        }),
      ],
      prevCycleSummaries: [
        makeSummary({
          groupId: "g1",
          totalExpensesCents: Number.POSITIVE_INFINITY,
        }),
      ],
      currentUserId: "u1",
      activeGroupId: "g1",
      cycleSlug: "2026-12",
      effectiveDisplayCurrency: "USD",
      personalShareCapCents: Number.POSITIVE_INFINITY,
    };

    for (const mode of ["g1", "all"] as const) {
      const dash = computeDashboardKpiSummary({
        ...corruptParams,
        activeGroupId: mode,
      });
      const exp = computeExpensesKpiSummary({
        ...corruptParams,
        activeGroupId: mode,
      });

      for (const res of [dash, exp]) {
        expect(res.totalGroupExpensesCents).toBe(0);
        expect(res.previousCycleExpensesCents).toBe(0);
        expect(res.transactionCount).toBe(0);
        expect(res.personalShareCents).toBe(0);
        expect(res.netSettlementCents).toBe(0);
        expect(res.pendingItemsCount).toBe(0);
        expect(res.youOweCount).toBe(0);
        expect(res.youOwePeerCount).toBe(0);
        expect(res.owedToYouCount).toBe(0);
        expect(res.pendingPeerCount).toBe(0);
        expect(res.operationalBudgetCents).toBeNull();
        expect(res.budgetUtilizationPercent).toBeNull();
        expect(res.personalShareCapCents).toBeNull();
        expect(res.personalCapPercent).toBeNull();
        expect(res.momDeltaPercent).toBeNull();
        expect(res.nextSettlementDateIso).toBe("2027-01-01");
        expect(res.categoryTotals).toEqual([
          { category: "Misc", amountCents: 0, transactionCount: 0 },
        ]);
      }
    }
  });
});

describe("billing cycle helpers, member permissions, shares, and filter parsers", () => {
  it("clamps anchor days (including NaN) and steps cycles safely across year boundaries", () => {
    expect(getBillingCycleDateRange("2026-12", 15)).toEqual({
      periodStart: "2026-12-15",
      periodEnd: "2027-01-14",
    });
    expect(getBillingCycleDateRange("2026-12", 0)).toEqual({
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
    });
    expect(getBillingCycleDateRange("2026-12", 31)).toEqual({
      periodStart: "2026-12-28",
      periodEnd: "2027-01-27",
    });
    expect(getBillingCycleDateRange("2026-12", Number.NaN)).toEqual({
      periodStart: "2026-12-01",
      periodEnd: "2026-12-31",
    });

    const win = getBillingCycleWindow("2026-12", Number.NaN);
    expect(win.startMs).toBe(Date.UTC(2026, 11, 1, 0, 0, 0, 0));
    expect(win.endMs).toBe(Date.UTC(2027, 0, 1, 0, 0, 0, 0));

    expect(stepDashboardCycleSlugSafe("2026-12", 1)).toBe("2027-01");
    expect(stepDashboardCycleSlugSafe("2026-01", -1)).toBe("2025-12");
    expect(stepDashboardCycleSlugSafe("2026-12", Number.NaN)).toBe("2026-12");
    expect(stepExpensesCycleSlugSafe("2026-12", Number.POSITIVE_INFINITY)).toBe(
      "2026-12",
    );

    expect(formatShortCycleLabel("2026-12")).toBe("Dec 2026");
    expect(formatShortCycleLabel("not-a-cycle")).toBe("not-a-cycle");
    expect(formatCycleRangePill("2026-12", 1)).toBe("Cycle: Dec 1-31");
    expect(formatCycleRangePill("2026-12", 15)).toBe("Cycle: Dec 15-Jan 14");
  });

  it("detects closed billing cycles accurately including NaN anchorDay fallback", () => {
    const cycles: BillingCycleResource[] = [
      {
        id: "bc-1",
        groupId: "g1",
        periodStart: "2026-12-01T00:00:00.000Z",
        periodEnd: "2026-12-31T23:59:59.000Z",
        status: "CLOSED",
      },
      {
        id: "bc-2",
        groupId: "g2",
        periodStart: "2026-12-01T00:00:00.000Z",
        periodEnd: "2026-12-31T23:59:59.000Z",
        status: "OPEN",
      },
    ];

    expect(
      isDashboardBillingCycleClosedForWindow("g1", "2026-12", 1, cycles),
    ).toBe(true);
    expect(
      isExpensesBillingCycleClosedForWindow(
        "g1",
        "2026-12",
        Number.NaN,
        cycles,
      ),
    ).toBe(true);
    expect(
      isDashboardBillingCycleClosedForWindow("g2", "2026-12", 1, cycles),
    ).toBe(false);
    expect(
      isExpensesBillingCycleClosedForWindow("g1", "2026-11", 1, cycles),
    ).toBe(false);
  });

  it("extracts user shares safely for negative adjustments, missing users, and non-finite inputs", () => {
    const expense = makeExpense({
      splitBreakdown: [
        { userId: "u1", shareCents: -450.9 },
        { userId: "u2", shareCents: Number.NaN },
        { userId: "u3", shareCents: -0.4 },
      ],
    });

    expect(getDashboardUserShareCents(expense, "u1")).toBe(-450);
    expect(getExpensesUserShareCents(expense, "u1")).toBe(-450);
    expect(getDashboardUserShareCents(expense, "u2")).toBe(0);
    expect(getExpensesUserShareCents(expense, "u2")).toBe(0);
    expect(getDashboardUserShareCents(expense, "u3")).toBe(0);
    expect(getExpensesUserShareCents(expense, "missing")).toBe(0);
  });

  it("enforces expense permissions across roles, creator ownership, locks, archived groups, and membership states", () => {
    const unlockedByBob = makeExpense({
      createdBy: "u2",
      paidBy: "u1",
      isLocked: false,
    });
    const lockedByBob = makeExpense({
      createdBy: "u2",
      paidBy: "u2",
      isLocked: true,
    });

    // Active ADMIN (non-creator) can edit/delete unlocked, log adjustment on locked
    const adminGroup = makeGroup({
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
    });
    expect(
      getExpensePermissions({
        expense: unlockedByBob,
        group: adminGroup,
        currentUserId: "u1",
      }),
    ).toEqual({ canEdit: true, canDelete: true, canLogAdjustment: false });
    expect(
      getExpensePermissions({
        expense: lockedByBob,
        group: adminGroup,
        currentUserId: "u1",
      }),
    ).toEqual({ canEdit: false, canDelete: false, canLogAdjustment: true });

    // Active MEMBER who is creator can edit/delete unlocked
    const memberGroup = makeGroup({
      currentUserRole: "MEMBER",
      currentUserStatus: undefined,
    });
    expect(
      getExpensePermissions({
        expense: unlockedByBob,
        group: memberGroup,
        currentUserId: "u2",
      }),
    ).toEqual({ canEdit: true, canDelete: true, canLogAdjustment: false });

    // Active MEMBER who is NOT creator (even if payer) cannot edit/delete unlocked
    expect(
      getExpensePermissions({
        expense: unlockedByBob,
        group: memberGroup,
        currentUserId: "u1",
      }),
    ).toEqual({ canEdit: false, canDelete: false, canLogAdjustment: false });

    // ARCHIVED group blocks all mutations and adjustments even for active ADMIN creator
    const archivedGroup = makeGroup({
      status: "ARCHIVED",
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
    });
    expect(
      getExpensePermissions({
        expense: unlockedByBob,
        group: archivedGroup,
        currentUserId: "u2",
      }),
    ).toEqual({ canEdit: false, canDelete: false, canLogAdjustment: false });
    expect(
      getExpensePermissions({
        expense: lockedByBob,
        group: archivedGroup,
        currentUserId: "u2",
      }),
    ).toEqual({ canEdit: false, canDelete: false, canLogAdjustment: false });

    // FORMER_MEMBER user or missing group blocks all actions
    const formerMemberGroup = makeGroup({
      currentUserRole: "ADMIN",
      currentUserStatus: "FORMER_MEMBER",
    });
    expect(
      getExpensePermissions({
        expense: unlockedByBob,
        group: formerMemberGroup,
        currentUserId: "u2",
      }),
    ).toEqual({ canEdit: false, canDelete: false, canLogAdjustment: false });
    expect(
      getExpensePermissions({
        expense: lockedByBob,
        group: null,
        currentUserId: "u1",
      }),
    ).toEqual({ canEdit: false, canDelete: false, canLogAdjustment: false });
  });

  it("evaluates settled status, category matching, and URL param parsers", () => {
    expect(
      isGroupSettledForUser(
        "g1",
        "u1",
        [
          makeBalance({
            groupId: "g1",
            userId: "u1",
            balanceCents: 0,
            unsettledExpenseCount: 0,
          }),
        ],
        [],
      ),
    ).toBe(true);
    expect(
      isGroupSettledForUser(
        "g1",
        "u1",
        [
          makeBalance({
            groupId: "g1",
            userId: "u1",
            balanceCents: 0,
            unsettledExpenseCount: 1,
          }),
        ],
        [],
      ),
    ).toBe(false);
    expect(
      isGroupSettledForUser(
        "g1",
        "u1",
        [],
        [
          makeDebt({
            groupId: "g1",
            payerId: "u2",
            recipientId: "u1",
            amountCents: 500,
          }),
        ],
      ),
    ).toBe(false);
    expect(
      isGroupSettledForUser(
        "g1",
        "u1",
        [],
        [
          makeDebt({
            groupId: "g1",
            payerId: "u2",
            recipientId: "u1",
            amountCents: 0,
          }),
        ],
      ),
    ).toBe(true);

    expect(matchesExpenseCategory("Food & Drink", "dining")).toBe(true);
    expect(matchesExpenseCategory("Public Transit", "travel")).toBe(true);
    expect(matchesExpenseCategory("Rent", "groceries")).toBe(false);
    expect(matchesExpenseCategory("Rent", "all")).toBe(true);

    expect(parseOwnershipParam("paid-by-me")).toBe("paid-by-me");
    expect(parseOwnershipParam("invalid")).toBe("all");
    expect(parseStatusParam("pending")).toBe("pending");
    expect(parseStatusParam(null)).toBe("all");
    expect(parseSortParam("share-desc")).toBe("share-desc");
    expect(parseSortParam("unknown")).toBe("date-desc");
    expect(parsePageParam("3")).toBe(3);
    expect(parsePageParam("0")).toBe(1);
    expect(parsePageParam("-2")).toBe(1);
    expect(parseCategoryParam("  \u0000Dining\u001F  ")).toBe("Dining");
    expect(parseCategoryParam("ALL")).toBe("all");
  });
});
