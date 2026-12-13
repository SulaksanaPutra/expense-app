// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DashboardKpiRow } from "@/app/(app)/dashboard/components/dashboard-kpi-row";
import { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";

afterEach(() => {
  cleanup();
});

describe("Proof #131: Dashboard 0-group empty state still shows Manual cycle close / mobile date", () => {
  it("proves DashboardKpiRow has no 0-group empty-state copy on desktop or mobile YOU OWE cards", () => {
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

    // Defect #131 (partial): With 0 groups, desktop shows "Manual cycle close" instead of a
    // 0-group message ("No active billing cycles"), and mobile still renders the date label.
    expect(screen.getByText("Manual cycle close")).toBeInTheDocument();
    expect(
      screen.getByText(`0 peers · ${emptyKpi.nextSettlementDateLabel}`),
    ).toBeInTheDocument();
  });
});
