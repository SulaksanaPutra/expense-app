"use client";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";

import * as React from "react";
import {
  AlertCircle,
  FileText,
  PieChart,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ProgressBar } from "@/components/ui/progress";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { formatMinorUnits } from "@/utils/money";

export interface ExpensesKpiRowProps {
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  filteredCount: number;
  cycleShortLabel: string;
  prevCycleShort: string;
  hasSettleableDebts: boolean;
  onSettleNow: () => void;
}

export function ExpensesKpiRow({
  kpi,
  filteredCount,
  cycleShortLabel,
  prevCycleShort,
  hasSettleableDebts,
  onSettleNow,
}: ExpensesKpiRowProps) {
  const capPctRaw = kpi.personalCapPercent ?? 0;
  const capPctClamped = Math.min(Math.max(Math.round(capPctRaw), 0), 100);

  return (
    <section
      aria-label="Expense ledger metrics"
      data-tour="expenses-kpis"
      className="motion-page-reveal grid grid-cols-1 gap-5 md:grid-cols-3"
    >
      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-total-group-expenses"
        className="flex min-w-0 flex-col justify-between gap-4 tabular-nums"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-outline">
            TOTAL GROUP EXPENSES
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-outline">
            <FileText className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-3xl font-semibold leading-tight tracking-tight text-ink">
            {formatMinorUnits(kpi.totalGroupExpensesCents, kpi.displayCurrency)}
          </span>
          {kpi.hasMixedCurrencies && (
            <Badge tone="neutral" size="sm">
              Multi-currency
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-body-sm text-outline">
            {filteredCount} filtered{" "}
            {filteredCount === 1 ? "expense" : "expenses"} · {cycleShortLabel}
          </span>
          {kpi.momDeltaPercent !== null ? (
            <Badge
              tone={kpi.momDeltaPercent <= 0 ? "success" : "warning"}
              size="sm"
              className="tabular-nums"
            >
              {kpi.momDeltaPercent <= 0 ? (
                <TrendingDown className="h-3 w-3" aria-hidden="true" />
              ) : (
                <TrendingUp className="h-3 w-3" aria-hidden="true" />
              )}
              <span>
                {kpi.momDeltaPercent > 0 ? "+" : ""}
                {kpi.momDeltaPercent}% MoM
              </span>
            </Badge>
          ) : (
            <Badge tone="neutral" size="sm">
              No {prevCycleShort} baseline
            </Badge>
          )}
        </div>
      </Card>

      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-personal-share"
        className="flex min-w-0 flex-col justify-between gap-4 tabular-nums"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wider text-outline">
              YOUR PERSONAL SHARE
            </span>
            <InfoTooltip
              label="About Your Monthly Share Cap"
              content="Measures only your allocated share of group expenses this month — not the full receipt total paid by the group."
              side="bottom"
            />
          </span>
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-outline">
            <PieChart className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="flex flex-wrap items-baseline gap-2">
          <span className="text-3xl font-semibold leading-tight tracking-tight text-ink">
            {formatMinorUnits(kpi.personalShareCents, kpi.displayCurrency)}
          </span>
          <Badge tone="neutral" size="sm" className="tabular-nums">
            {kpi.personalShareOfTotalPercent.toFixed(1)}% of total
          </Badge>
        </div>
        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-outline">
              {kpi.personalShareCapCents !== null &&
              kpi.personalShareCapCents > 0
                ? `Monthly Cap (${formatMinorUnits(kpi.personalShareCapCents, kpi.displayCurrency)})`
                : "Monthly Cap (Not set)"}
            </span>
            <span className="font-semibold text-ink">
              {kpi.personalCapPercent !== null
                ? `${kpi.personalCapPercent.toFixed(1)}%`
                : "—"}
            </span>
          </div>
          <ProgressBar
            value={capPctClamped}
            max={100}
            tone="auto"
            size="sm"
            label="Monthly Cap"
          />
        </div>
      </Card>

      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-unsettled-pending"
        className="flex min-w-0 flex-col justify-between gap-4 tabular-nums"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-outline">
            UNSETTLED / PENDING
          </span>
          <span
            className={
              kpi.unsettledTotalCents > 0
                ? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-red-200 bg-red-50 text-danger"
                : "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-outline"
            }
          >
            <AlertCircle className="h-4 w-4" aria-hidden="true" />
          </span>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span
            className={
              kpi.unsettledTotalCents > 0
                ? "text-3xl font-semibold leading-tight tracking-tight text-danger"
                : "text-3xl font-semibold leading-tight tracking-tight text-ink"
            }
          >
            {formatMinorUnits(kpi.unsettledTotalCents, kpi.displayCurrency)}
          </span>
          {hasSettleableDebts && (
            <Button
              id="expenses-settle-now-btn"
              type="button"
              variant="ghost"
              size="sm"
              onClick={onSettleNow}
              className="h-7 px-2.5 text-xs text-primary"
            >
              Settle now
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <span className="text-body-sm text-outline">
            {kpi.unsettledTotalCents > 0 || kpi.pendingItemsCount > 0
              ? `${kpi.pendingItemsCount} pending ${kpi.pendingItemsCount === 1 ? "item" : "items"} · ${kpi.pendingPeerCount} ${kpi.pendingPeerCount === 1 ? "peer" : "peers"}`
              : "All balances settled"}
          </span>
          {kpi.unsettledTotalCents > 0 || kpi.pendingItemsCount > 0 ? (
            <Badge tone="warning" size="sm" dot>
              Action needed
            </Badge>
          ) : (
            <Badge tone="success" size="sm">
              Settled
            </Badge>
          )}
        </div>
      </Card>
    </section>
  );
}
