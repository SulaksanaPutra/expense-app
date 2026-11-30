"use client";

import * as React from "react";
import { ArrowUpRight, Receipt, TrendingDown, TrendingUp } from "lucide-react";
import { Badge, Card } from "@/components/ui";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { cn } from "@/lib/cn";
import {
  computeExpensesKpiSummary,
  type ExpenseGroupInfo,
} from "@/lib/expenses/ledger";
import { formatMinorUnits } from "@/lib/money";

export interface DashboardKpiRowProps {
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  activeLedgerGroup: ExpenseGroupInfo | null;
  scopedGroupsCount: number;
  shortCycleLabel: string;
  prevShortCycleLabel: string;
}

export function DashboardKpiRow({
  kpi,
  activeLedgerGroup,
  scopedGroupsCount,
  shortCycleLabel,
  prevShortCycleLabel,
}: DashboardKpiRowProps) {
  const netSettlementCents = kpi.netSettlementCents;

  return (
    <section
      data-tour="dashboard-kpis"
      className="motion-page-reveal grid grid-cols-1 gap-6 md:grid-cols-3"
    >
      {/* Card 1: Net Settlement Balance */}
      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-net-settlement-balance"
        className="flex flex-col justify-between gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
              NET SETTLEMENT BALANCE
            </span>
            <InfoTooltip
              label="About Net Settlement Balance"
              content="Your net position across all active groups after recorded settlements. Positive means peers owe you; negative means you owe peers."
              side="bottom"
              align="start"
            />
          </span>
          <span
            className={cn(
              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border",
              netSettlementCents < 0
                ? "border-red-200 bg-red-50 text-danger"
                : "border-emerald-200 bg-emerald-50 text-emerald-800",
            )}
          >
            {netSettlementCents < 0 ? (
              <TrendingDown className="h-5 w-5" aria-hidden="true" />
            ) : (
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <p
            className={cn(
              "text-3xl leading-tight font-bold tracking-tight tabular-nums",
              netSettlementCents > 0
                ? "text-emerald-800"
                : netSettlementCents < 0
                  ? "text-danger"
                  : "text-ink",
            )}
          >
            {formatMinorUnits(netSettlementCents, kpi.displayCurrency, {
              showPlus: true,
            })}
          </p>
          <p className="text-body-sm text-ink-muted-48 tabular-nums">
            You are owed {formatMinorUnits(kpi.owedToYouCents, kpi.displayCurrency)} · You owe{" "}
            {formatMinorUnits(kpi.youOweCents, kpi.displayCurrency)}
          </p>
        </div>

        <div className="border-t border-divider-soft pt-2">
          <span className="text-label-sm font-semibold text-ink-muted-48 tabular-nums">
            {activeLedgerGroup
              ? `Verified in ${activeLedgerGroup.name} · ${kpi.displayCurrency}`
              : `All settlements verified across ${scopedGroupsCount} ${scopedGroupsCount === 1 ? "group" : "groups"}`}
          </span>
        </div>
      </Card>

      {/* Card 2: Total Spent (Cycle) */}
      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-total-spent"
        className="flex flex-col justify-between gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
            TOTAL SPENT ({shortCycleLabel.toUpperCase()})
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-ink-muted-48">
            <Receipt className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <p className="text-3xl leading-tight font-bold tracking-tight tabular-nums text-ink">
              {formatMinorUnits(kpi.totalGroupExpensesCents, kpi.displayCurrency)}
            </p>
            {kpi.momDeltaPercent !== null && (
              <Badge
                tone={kpi.momDeltaPercent <= 0 ? "success" : "warning"}
                size="sm"
                data-testid="kpi-mom-delta"
                className="whitespace-nowrap tabular-nums"
              >
                {kpi.momDeltaPercent > 0 ? "+" : ""}
                {kpi.momDeltaPercent.toFixed(1)}% vs {prevShortCycleLabel}
              </Badge>
            )}
          </div>
          <p className="text-body-sm text-ink-muted-48 tabular-nums">
            Your share: {formatMinorUnits(kpi.personalShareCents, kpi.displayCurrency)} ·{" "}
            {kpi.transactionCount} {kpi.transactionCount === 1 ? "expense" : "expenses"}
          </p>
        </div>

        <div className="border-t border-divider-soft pt-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48 tabular-nums">
            BUDGET UTILIZATION:{" "}
            {kpi.budgetUtilizationPercent !== null
              ? `${kpi.budgetUtilizationPercent.toFixed(1)}%`
              : "N/A"}
          </span>
        </div>
      </Card>

      {/* Card 3: You Owe */}
      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-you-owe"
        className="flex flex-col justify-between gap-4"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
            YOU OWE
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-red-200 bg-red-50 text-danger">
            <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>

        <div className="flex flex-col gap-1">
          <p
            className={cn(
              "text-3xl leading-tight font-bold tracking-tight tabular-nums",
              kpi.youOweCents > 0 ? "text-danger" : "text-ink",
            )}
          >
            {formatMinorUnits(kpi.youOweCents, kpi.displayCurrency)}
          </p>
          <p className="text-body-sm text-ink-muted-48 tabular-nums">
            {kpi.youOweCount} pending {kpi.youOweCount === 1 ? "balance" : "balances"} ·{" "}
            {kpi.youOwePeerCount} {kpi.youOwePeerCount === 1 ? "peer" : "peers"}
          </p>
        </div>

        <div className="border-t border-divider-soft pt-2">
          <span className="text-label-sm font-semibold text-ink-muted-48 tabular-nums">
            Next auto-reconciliation: {kpi.nextSettlementDateLabel}
          </span>
        </div>
      </Card>
    </section>
  );
}
