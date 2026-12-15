// @vitest-environment jsdom
/**
 * Issue #131 — Dashboard 0-group empty state copy on YOU OWE KPI card.
 *
 * Verifies that when `scopedGroupsCount === 0`, both desktop and mobile YOU OWE
 * cards display "No active billing cycles" instead of "Manual cycle close" or a
 * synthetic `0 peers · <date>` settlement label.
 */

import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardKpiRow } from "@/components/shared/dashboard/dashboard-kpi-row";
import { computeDashboardKpiSummary } from "@/components/shared/dashboard/utils/dashboard-rollup";

afterEach(() => {
  cleanup();
});

describe("Issue #131: Dashboard 0-group YOU OWE empty-state copy", () => {
  it("renders 'No active billing cycles' on desktop and mobile when scopedGroupsCount is 0", () => {
    const emptyKpi = computeDashboardKpiSummary({
      currentUserId: "user-1",
      activeGroupId: "all",
      cycleSlug: "2026-11",
      scopedGroups: [],
      cycleSummaries: [],
      prevCycleSummaries: [],
      balances: [],
      debts: [],
      effectiveDisplayCurrency: "USD",
      fxRatesToTarget: {},
    });

    render(
      <DashboardKpiRow
        kpi={emptyKpi}
        activeLedgerGroup={null}
        scopedGroupsCount={0}
        shortCycleLabel="Nov 2026"
        prevShortCycleLabel="Oct 2026"
        hasAutoSettleGroup={false}
      />,
    );

    expect(screen.getAllByText("No active billing cycles")).toHaveLength(2);
    expect(screen.queryByText("Manual cycle close")).not.toBeInTheDocument();
    expect(
      screen.queryByText(`0 peers · ${emptyKpi.nextSettlementDateLabel}`),
    ).not.toBeInTheDocument();
  });
});
