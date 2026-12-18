"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";

import * as React from "react";
import {
  ArrowUpRight,
  Receipt,
  Scale,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";

export interface DashboardKpiRowProps {
  kpi: ReturnType<typeof computeDashboardKpiSummary>;
  activeLedgerGroup: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  } | null;
  scopedGroupsCount: number;
  shortCycleLabel: string;
  prevShortCycleLabel: string;
  hasAutoSettleGroup?: boolean;
}

const KPI_COUNT = 3;

export function DashboardKpiRow({
  kpi,
  activeLedgerGroup,
  scopedGroupsCount,
  shortCycleLabel,
  prevShortCycleLabel,
  hasAutoSettleGroup = true,
}: DashboardKpiRowProps) {
  const netSettlementCents = kpi.netSettlementCents;
  const [activeIndex, setActiveIndex] = React.useState(0);
  const touchStartXRef = React.useRef<number | null>(null);

  const handleNextKpi = () => setActiveIndex((prev) => (prev + 1) % KPI_COUNT);

  const handleTouchStart = (e: React.TouchEvent<HTMLElement>) => {
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e: React.TouchEvent<HTMLElement>) => {
    const startX = touchStartXRef.current;
    touchStartXRef.current = null;
    const endX = e.changedTouches[0]?.clientX ?? null;
    if (startX === null || endX === null) return;
    const deltaX = endX - startX;
    if (Math.abs(deltaX) < 40) return;
    setActiveIndex((prev) =>
      deltaX < 0 ? (prev + 1) % KPI_COUNT : (prev - 1 + KPI_COUNT) % KPI_COUNT,
    );
  };

  const groupLabel = `${scopedGroupsCount} ${scopedGroupsCount === 1 ? "group" : "groups"}`;

  return (
    <section
      aria-label="Key metrics carousel"
      data-tour="dashboard-kpis"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="motion-page-reveal grid grid-cols-1 gap-6 lg:grid-cols-3"
    >
      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-net-settlement-balance"
        className={cn(
          "flex-col justify-between gap-3.5 border-primary/25 bg-surface-container-lowest ring-1 ring-primary/10 shadow-xs lg:gap-4 lg:bg-canvas",
          activeIndex === 0
            ? "flex motion-panel-swap lg:animate-none"
            : "hidden lg:flex",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5">
            <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
              NET SETTLEMENT BALANCE
            </span>
            <span className="hidden lg:inline-flex">
              <InfoTooltip
                label="About Net Settlement Balance"
                content="Your net position across all active groups after recorded settlements. Positive means peers owe you; negative means you owe peers."
                side="bottom"
                align="start"
              />
            </span>
          </span>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-canvas text-ink-muted-48 lg:hidden">
            <Scale className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span
            className={cn(
              "hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border lg:inline-flex",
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

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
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
            {netSettlementCents === 0 && (
              <span className="hidden lg:inline-flex">
                <Badge
                  tone="success"
                  size="sm"
                  dot
                  data-testid="kpi-nothing-to-settle-badge"
                  className="shrink-0"
                >
                  Nothing to settle
                </Badge>
              </span>
            )}
          </div>
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <Badge
              tone={netSettlementCents < 0 ? "danger" : "success"}
              size="sm"
              dot
              className="shrink-0"
            >
              {netSettlementCents > 0
                ? "Owed to you"
                : netSettlementCents < 0
                  ? "You owe"
                  : "Nothing to settle"}
            </Badge>
            <span className="truncate text-xs text-ink-muted-48 tabular-nums">
              {activeLedgerGroup
                ? `${activeLedgerGroup.name} · ${kpi.displayCurrency}`
                : `Across ${groupLabel}`}
            </span>
          </div>
          <p className="hidden text-body-sm text-ink-muted-48 tabular-nums lg:block">
            You are owed{" "}
            {formatMinorUnits(kpi.owedToYouCents, kpi.displayCurrency)} · You
            owe {formatMinorUnits(kpi.youOweCents, kpi.displayCurrency)}
          </p>
        </div>

        <div className="hidden border-t border-divider-soft pt-2 lg:block">
          <span className="text-label-sm font-semibold text-ink-muted-48 tabular-nums">
            {activeLedgerGroup
              ? `Verified in ${activeLedgerGroup.name} · ${kpi.displayCurrency}`
              : `All settlements verified across ${groupLabel}`}
          </span>
        </div>
      </Card>

      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-total-spent"
        className={cn(
          "flex-col justify-between gap-3.5 bg-surface-container-lowest lg:gap-4 lg:bg-canvas",
          activeIndex === 1
            ? "flex motion-panel-swap lg:animate-none"
            : "hidden lg:flex",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
            TOTAL SPENT ({shortCycleLabel.toUpperCase()})
          </span>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-canvas text-ink-muted-48 lg:hidden">
            <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-hairline bg-surface-pearl text-ink-muted-48 lg:inline-flex">
            <Receipt className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>

        <div className="flex flex-col gap-1.5 lg:gap-1">
          <div className="flex flex-wrap items-baseline gap-2.5">
            <p className="text-3xl leading-tight font-bold tracking-tight tabular-nums text-ink">
              {formatMinorUnits(
                kpi.totalGroupExpensesCents,
                kpi.displayCurrency,
              )}
            </p>
            {kpi.momDeltaPercent !== null && (
              <Badge
                tone={kpi.momDeltaPercent <= 0 ? "success" : "warning"}
                size="sm"
                data-testid="kpi-mom-delta"
                className="hidden whitespace-nowrap tabular-nums lg:inline-flex"
              >
                {kpi.momDeltaPercent > 0 ? "+" : ""}
                {kpi.momDeltaPercent.toFixed(1)}% vs {prevShortCycleLabel}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-divider-soft bg-surface-pearl px-2.5 py-1.5">
            <span className="text-xs font-medium text-ink-muted-48">
              Total group spending
            </span>
            <span className="text-xs font-semibold text-ink tabular-nums">
              {kpi.transactionCount}{" "}
              {kpi.transactionCount === 1 ? "expense" : "expenses"}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-divider-soft bg-surface-pearl px-2.5 py-1.5">
            <span className="text-xs font-medium text-ink-muted-48">
              Your share
            </span>
            <span className="text-xs font-bold text-ink tabular-nums">
              {formatMinorUnits(kpi.personalShareCents, kpi.displayCurrency)}
            </span>
          </div>
          {kpi.momDeltaPercent !== null && (
            <div className="flex items-center lg:hidden">
              <Badge
                tone={kpi.momDeltaPercent <= 0 ? "success" : "warning"}
                size="sm"
                className="shrink-0 whitespace-nowrap tabular-nums"
              >
                {kpi.momDeltaPercent > 0 ? "+" : ""}
                {kpi.momDeltaPercent.toFixed(1)}% vs {prevShortCycleLabel}
              </Badge>
            </div>
          )}
        </div>

        <div className="hidden border-t border-divider-soft pt-2 lg:block">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48 tabular-nums">
            BUDGET UTILIZATION:{" "}
            {kpi.budgetUtilizationPercent !== null
              ? `${kpi.budgetUtilizationPercent.toFixed(1)}%`
              : "N/A"}
          </span>
        </div>
      </Card>

      <Card
        variant="kpi"
        padding="md"
        data-testid="kpi-you-owe"
        className={cn(
          "flex-col justify-between gap-3.5 bg-surface-container-lowest lg:gap-4 lg:bg-canvas",
          activeIndex === 2
            ? "flex motion-panel-swap lg:animate-none"
            : "hidden lg:flex",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
            YOU OWE
          </span>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-hairline bg-surface-canvas text-ink-muted-48 lg:hidden">
            <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="hidden h-9 w-9 shrink-0 items-center justify-center rounded-full border border-red-200 bg-red-50 text-danger lg:inline-flex">
            <ArrowUpRight className="h-5 w-5" aria-hidden="true" />
          </span>
        </div>

        <div className="flex flex-col gap-1.5 lg:gap-1">
          <p
            className={cn(
              "text-3xl leading-tight font-bold tracking-tight tabular-nums",
              kpi.youOweCents > 0 ? "text-danger" : "text-ink",
            )}
          >
            {formatMinorUnits(kpi.youOweCents, kpi.displayCurrency)}
          </p>
          <div className="flex min-w-0 items-center gap-2 lg:hidden">
            <Badge
              tone={kpi.youOweCents > 0 ? "danger" : "success"}
              size="sm"
              dot
              className="shrink-0 tabular-nums"
            >
              {kpi.youOweCents > 0
                ? `${kpi.youOweCount} pending`
                : "No pending debts"}
            </Badge>
            <span className="truncate text-xs text-ink-muted-48 tabular-nums">
              {scopedGroupsCount === 0
                ? "No active billing cycles"
                : `${kpi.youOwePeerCount} ${kpi.youOwePeerCount === 1 ? "peer" : "peers"} · ${kpi.nextSettlementDateLabel}`}
            </span>
          </div>
          <p className="hidden text-body-sm text-ink-muted-48 tabular-nums lg:block">
            {kpi.youOweCount} pending{" "}
            {kpi.youOweCount === 1 ? "balance" : "balances"} ·{" "}
            {kpi.youOwePeerCount} {kpi.youOwePeerCount === 1 ? "peer" : "peers"}
          </p>
        </div>

        <div className="hidden border-t border-divider-soft pt-2 lg:block">
          <span className="text-label-sm font-semibold text-ink-muted-48 tabular-nums">
            {scopedGroupsCount === 0
              ? "No active billing cycles"
              : hasAutoSettleGroup
                ? `Next auto-reconciliation: ${kpi.nextSettlementDateLabel}`
                : "Manual cycle close"}
          </span>
        </div>
      </Card>

      <div className="flex items-center justify-between rounded-card border border-hairline bg-surface-container-lowest px-4 py-2.5 lg:hidden">
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((dotIdx) => (
            <Button
              key={dotIdx}
              id={`dashboard-kpi-dot-${dotIdx}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Show KPI ${dotIdx + 1} of ${KPI_COUNT}`}
              aria-pressed={activeIndex === dotIdx}
              onClick={() => setActiveIndex(dotIdx)}
              className="h-6 min-h-6 min-w-6 px-0.5 py-0 hover:bg-transparent"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "block h-1.5 rounded-pill transition-all motion-reduce:transition-none",
                  activeIndex === dotIdx
                    ? "w-5 bg-primary"
                    : "w-1.5 bg-surface-dim",
                )}
              />
            </Button>
          ))}
        </div>
        <Button
          id="dashboard-kpi-next-btn"
          type="button"
          variant="ghost"
          size="sm"
          data-testid="mobile-next-kpi-btn"
          onClick={handleNextKpi}
          className="h-auto px-1 py-0.5 text-xs font-semibold text-primary hover:bg-transparent hover:text-primary-focus"
        >
          Next KPI <span aria-hidden="true">→</span>
        </Button>
      </div>
    </section>
  );
}
