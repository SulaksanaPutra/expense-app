// @vitest-environment jsdom
/**
 * Issue #127 — /expenses lacks client-side live FX refresh and falls back to static rates.
 *
 * Problem:
 *   SSR fetches live FX rates on both /dashboard and /expenses, but client-side
 *   `src/app/(app)/expenses/hooks/use-expenses-ledger.ts` never calls `useDashboardFxRates`
 *   or `/api/fx` (unlike `use-dashboard-ledger.ts`). When a user switches display currency
 *   or group currency differs without a preloaded rate, `computeExpensesKpiSummary` silently
 *   falls back to static FX rates and diverges from live rates.
 *
 * What this test proves:
 *   1. `use-expenses-ledger.ts` has no client-side `useDashboardFxRates` / `/api/fx` hook.
 *   2. `computeExpensesKpiSummary` produces a different EUR->USD total without live FX rates.
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import { GROUP_STATUS, SPLIT_MODE } from "@/types";

describe("Proof #127: /expenses lacks client-side /api/fx refresh and falls back to static FX", () => {
  it("proves useExpensesLedgerState never invokes /api/fx client-side unlike dashboard", () => {
    const expensesHookPath = path.resolve(
      process.cwd(),
      "src/app/(app)/expenses/hooks/use-expenses-ledger.ts",
    );
    const dashboardHookPath = path.resolve(
      process.cwd(),
      "src/app/(app)/dashboard/hooks/use-dashboard-ledger.ts",
    );

    const expensesHookSrc = readFileSync(expensesHookPath, "utf8");
    const dashboardHookSrc = readFileSync(dashboardHookPath, "utf8");

    // Dashboard fetches live FX client-side via useDashboardFxRates; /expenses does not.
    expect(dashboardHookSrc).toContain("useDashboardFxRates");
    expect(expensesHookSrc).not.toContain("useDashboardFxRates");
    expect(expensesHookSrc).not.toContain("/api/fx");

    // When a display-currency pair (EUR -> USD) is absent from fxRatesToTarget,
    // computeExpensesKpiSummary silently falls back to static rates instead of live FX.
    const scopedGroups = [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Euro Trip",
        slug: "euro-trip",
        status: GROUP_STATUS.ACTIVE,
        baseCurrency: "EUR",
        splitMode: SPLIT_MODE.EQUAL,
        operationalBudgetCents: null,
        billingCycleAnchorDay: 1,
        members: [],
      },
    ];
    const summaries: GroupCycleSummaryResource[] = [
      {
        id: "22222222-2222-4222-8222-222222222222",
        groupId: scopedGroups[0].id,
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "EUR",
        totalExpensesCents: 10000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [{ category: "Food", amountCents: 10000, transactionCount: 1 }],
        memberTotals: [{ userId: "user-1", paidCents: 10000, shareCents: 5000 }],
        updatedAt: "2026-11-15T00:00:00Z",
      },
    ];

    const withStaticFallback = computeExpensesKpiSummary({
      currentUserId: "user-1",
      activeGroupId: "all",
      cycleSlug: "2026-11",
      scopedGroups,
      cycleSummaries: summaries,
      prevCycleSummaries: [],
      balances: [],
      debts: [],
      effectiveDisplayCurrency: "USD",
      fxRatesToTarget: {},
    });

    const withLiveRate = computeExpensesKpiSummary({
      currentUserId: "user-1",
      activeGroupId: "all",
      cycleSlug: "2026-11",
      scopedGroups,
      cycleSummaries: summaries,
      prevCycleSummaries: [],
      balances: [],
      debts: [],
      effectiveDisplayCurrency: "USD",
      fxRatesToTarget: { EUR: 1.25 },
    });

    // Proves the rollup diverges when live FX is not fetched client-side.
    expect(withLiveRate.totalGroupExpensesCents).toBe(12500);
    expect(withStaticFallback.totalGroupExpensesCents).not.toBe(
      withLiveRate.totalGroupExpensesCents,
    );
  });
});
