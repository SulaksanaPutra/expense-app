// @vitest-environment jsdom
/**
 * Issue #127 — Client-side live FX refresh for /expenses KPI rollups.
 *
 * Verifies that `useExpensesLedgerState` fetches `/api/fx` client-side in
 * All-Groups mode via `useDashboardFxRates` and merges live FX rates over
 * SSR `initialFxRates` when computing `kpi.totalGroupExpensesCents`.
 */

import * as React from "react";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import { useExpensesLedgerState } from "@/app/(app)/expenses/hooks/use-expenses-ledger";
import { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import { GROUP_STATUS, MEMBER_STATUS, SPLIT_MODE } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const EUR_GROUP_ID = "11111111-1111-4111-8111-111111111111";

const CYCLE_SUMMARY_FIXTURE: GroupCycleSummaryResource[] = [
  {
    id: "22222222-2222-4222-8222-222222222222",
    groupId: EUR_GROUP_ID,
    billingCycleId: null,
    cycleSlug: "2026-11",
    currency: "EUR",
    totalExpensesCents: 10000,
    totalSettledCents: 0,
    transactionCount: 1,
    categoryTotals: [
      { category: "Food", amountCents: 10000, transactionCount: 1 },
    ],
    memberTotals: [{ userId: "user-1", paidCents: 10000, shareCents: 5000 }],
    updatedAt: "2026-11-15T00:00:00Z",
  },
];

function LedgerFxProbe({
  initialFxRates,
}: {
  initialFxRates?: Readonly<Record<string, number>>;
}) {
  const eurGroup = React.useMemo(
    () => ({
      id: EUR_GROUP_ID,
      name: "Euro Trip",
      slug: "euro-trip",
      status: GROUP_STATUS.ACTIVE,
      baseCurrency: "EUR",
      splitMode: SPLIT_MODE.EQUAL,
      operationalBudgetCents: null,
      billingCycleAnchorDay: 1,
      members: [
        {
          userId: "user-1",
          fullName: "Alex",
          avatarUrl: null,
          status: MEMBER_STATUS.ACTIVE,
        },
      ],
    }),
    [],
  );

  const { kpi } = useExpensesLedgerState({
    currentUserId: "user-1",
    initialGroups: [eurGroup],
    initialExpenses: [],
    initialCycleSummaries: CYCLE_SUMMARY_FIXTURE,
    initialSettlements: [],
    initialBillingCycles: [],
    initialFxRates,
    activeGroupId: ALL_GROUPS_VALUE,
    cycle: "2026-11",
    searchQuery: "",
    ownershipFilter: "all",
    statusFilter: "all",
    selectedCategory: "all",
    sortBy: "date-desc",
    currentPage: 1,
    pageSize: 20,
    effectiveUserBaseCurrency: "USD",
  });

  return (
    <output data-testid="total-spend-cents">
      {kpi.totalGroupExpensesCents}
    </output>
  );
}

describe("Issue #127: /expenses client-side live FX refresh", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("fetches /api/fx client-side and recomputes KPI totals with live FX rates", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/fx")) {
        return new Response(
          JSON.stringify({
            data: { from: "EUR", to: "USD", rate: 1.5, source: "live" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.includes("cycle-summaries")) {
        return new Response(JSON.stringify({ data: CYCLE_SUMMARY_FIXTURE }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Not mocked" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<LedgerFxProbe initialFxRates={{ EUR: 1.1 }} />);

    await waitFor(() => {
      expect(screen.getByTestId("total-spend-cents").textContent).toBe("15000");
    });

    const fxCalls = fetchMock.mock.calls
      .map(([url]) => String(url))
      .filter((url) => url.includes("/api/fx?from=EUR&to=USD"));
    expect(fxCalls.length).toBeGreaterThanOrEqual(1);
  });

  it("applies provided fxRatesToTarget in computeExpensesKpiSummary", () => {
    const eurGroup = {
      id: EUR_GROUP_ID,
      name: "Euro Trip",
      slug: "euro-trip",
      status: GROUP_STATUS.ACTIVE,
      baseCurrency: "EUR",
      splitMode: SPLIT_MODE.EQUAL,
      operationalBudgetCents: null,
      billingCycleAnchorDay: 1,
      members: [],
    };

    const withLiveFx = computeExpensesKpiSummary({
      scopedGroups: [eurGroup],
      balances: [],
      debts: [],
      cycleSummaries: CYCLE_SUMMARY_FIXTURE,
      prevCycleSummaries: [],
      currentUserId: "user-1",
      activeGroupId: ALL_GROUPS_VALUE,
      cycleSlug: "2026-11",
      effectiveDisplayCurrency: "USD",
      personalShareCapCents: null,
      fxRatesToTarget: { EUR: 1.5 },
    });

    expect(withLiveFx.totalGroupExpensesCents).toBe(15000);
  });
});
