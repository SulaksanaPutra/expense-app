"use client";

import * as React from "react";
import Link from "next/link";
import { Badge, Card, ProgressBar } from "@/components/ui";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { computeExpensesKpiSummary } from "@/utils/expense-ledger";
import { formatMinorUnits } from "@/utils/money";

const CATEGORY_COLORS: Record<string, string> = {
  "Groceries & Food": "#0066cc",
  Groceries: "#0066cc",
  "Housing & Utilities": "#22c55e",
  "Rent & Housing": "#22c55e",
  Utilities: "#22c55e",
  "Dining & Social": "#f59e0b",
  "Dining Out": "#f59e0b",
  Dining: "#f59e0b",
  "Food & Drink": "#f59e0b",
  "Travel & Fuel": "#8b5cf6",
  "Transit & Travel": "#8b5cf6",
  Travel: "#8b5cf6",
  Transport: "#8b5cf6",
  Entertainment: "#ec4899",
  "Supplies & Misc": "#64748b",
  "Home Goods": "#64748b",
  "Household Supplies": "#64748b",
  General: "#64748b",
};

const CATEGORY_FALLBACK_PALETTE = [
  "#0066cc",
  "#22c55e",
  "#f59e0b",
  "#8b5cf6",
  "#ec4899",
  "#64748b",
];

function getCategoryColor(category: string, index = 0): string {
  if (CATEGORY_COLORS[category]) return CATEGORY_COLORS[category];
  const lower = category.toLowerCase();
  if (lower.includes("grocer")) return "#0066cc";
  if (lower.includes("utilit") || lower.includes("hous") || lower.includes("rent")) {
    return "#22c55e";
  }
  if (lower.includes("dining") || lower.includes("food") || lower.includes("drink")) {
    return "#f59e0b";
  }
  if (lower.includes("travel") || lower.includes("transit") || lower.includes("fuel")) {
    return "#8b5cf6";
  }
  if (lower.includes("entertain")) return "#ec4899";
  if (lower.includes("suppl") || lower.includes("misc") || lower.includes("general")) {
    return "#64748b";
  }
  return CATEGORY_FALLBACK_PALETTE[index % CATEGORY_FALLBACK_PALETTE.length];
}

export interface DashboardCategoryBreakdownCardProps {
  isDesktop?: boolean;
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  shortCycleLabel: string;
  cycleLabel: string;
  cycleRangePill: string;
  buildNavHref: (path: string) => string;
}

export function DashboardCategoryBreakdownCard({
  isDesktop = true,
  kpi,
  shortCycleLabel,
  cycleLabel,
  cycleRangePill,
  buildNavHref,
}: DashboardCategoryBreakdownCardProps) {
  const budgetPct = kpi.budgetUtilizationPercent;
  const isOverBudget = budgetPct !== null && budgetPct > 100;
  const isNearBudget = budgetPct !== null && budgetPct >= 85;
  const useBudgetAlertTone = isOverBudget || isNearBudget;

  return (
    <Card
      variant="section"
      padding="md"
      data-testid={isDesktop ? "category-breakdown-card" : undefined}
      data-tour="category-breakdown"
      className="flex flex-col justify-between lg:col-span-7"
    >
      <div>
        <div className="mb-1 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5">
              <h2 className="text-headline-md font-semibold tracking-tight text-ink">
                Monthly Category Breakdown
              </h2>
              <InfoTooltip
                label="About Monthly Category Breakdown"
                content="Tracks your group spend by category in the active billing cycle compared against your configured cap."
              />
            </div>
            <p className="mt-0.5 text-body-sm text-ink-muted-48 tabular-nums">
              {kpi.operationalBudgetCents !== null &&
              kpi.operationalBudgetCents > 0 ? (
                <>
                  {formatMinorUnits(
                    kpi.totalGroupExpensesCents,
                    kpi.displayCurrency,
                  )}{" "}
                  spent of{" "}
                  {formatMinorUnits(
                    kpi.operationalBudgetCents,
                    kpi.displayCurrency,
                  )}{" "}
                  {shortCycleLabel} target (
                  {(kpi.budgetUtilizationPercent ?? 0).toFixed(1)}%)
                </>
              ) : (
                <>
                  {formatMinorUnits(
                    kpi.totalGroupExpensesCents,
                    kpi.displayCurrency,
                  )}{" "}
                  spent across {kpi.categoryTotals.length}{" "}
                  {kpi.categoryTotals.length === 1
                    ? "category"
                    : "categories"}{" "}
                  in {shortCycleLabel}
                </>
              )}
            </p>
          </div>
          <Badge
            tone="neutral"
            size="sm"
            data-testid="category-cycle-pill"
            className="shrink-0 whitespace-nowrap tabular-nums"
          >
            {cycleRangePill}
          </Badge>
        </div>

        {/* Multi-segment ProgressBar (switches to danger >100% / warning >=85% of budget) */}
        <div className="mt-4 mb-5">
          <ProgressBar
            label="Monthly category spending breakdown"
            value={kpi.totalGroupExpensesCents}
            max={Math.max(
              useBudgetAlertTone && kpi.operationalBudgetCents
                ? kpi.operationalBudgetCents
                : kpi.totalGroupExpensesCents,
              1,
            )}
            size="md"
            segments={
              !useBudgetAlertTone && kpi.totalGroupExpensesCents > 0
                ? kpi.categoryTotals.slice(0, 6).map((cat, idx) => ({
                    id: cat.category,
                    label: cat.category,
                    value: cat.amountCents,
                    color: getCategoryColor(cat.category, idx),
                  }))
                : undefined
            }
            tone={
              isOverBudget
                ? "danger"
                : isNearBudget
                  ? "warning"
                  : "primary"
            }
          />
        </div>

        {/* 6-Category Ranked List */}
        {kpi.categoryTotals.length === 0 ? (
          <div className="rounded-panel border border-hairline bg-surface-pearl p-4 text-body-sm text-ink-muted-48">
            No expenses logged in {cycleLabel} yet. Use + Add Expense to record
            a shared bill.
          </div>
        ) : (
          <div className="space-y-1" data-testid="category-breakdown-list">
            {kpi.categoryTotals.slice(0, 6).map((cat, idx) => {
              const pct =
                kpi.totalGroupExpensesCents > 0
                  ? Math.round(
                      (cat.amountCents / kpi.totalGroupExpensesCents) * 100,
                    )
                  : 0;
              const pctLabel =
                cat.amountCents > 0 && kpi.totalGroupExpensesCents > 0 && pct === 0
                  ? "<1%"
                  : `${pct}%`;
              const baseHref = buildNavHref("/expenses");
              const sep = baseHref.includes("?") ? "&" : "?";
              const catHref = `${baseHref}${sep}cat=${encodeURIComponent(cat.category)}`;
              return (
                <Link
                  key={cat.category}
                  id={`dashboard-category-row-${idx}`}
                  href={catHref}
                  data-testid={`category-row-${idx}`}
                  aria-label={`${cat.category}: ${formatMinorUnits(cat.amountCents, kpi.displayCurrency)} (${pctLabel})`}
                  className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 transition-colors hover:bg-surface-pearl"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        backgroundColor: getCategoryColor(cat.category, idx),
                      }}
                    />
                    <span className="truncate text-body-sm font-medium text-ink">
                      {cat.category}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className="text-body-sm font-semibold tabular-nums text-ink">
                      {formatMinorUnits(cat.amountCents, kpi.displayCurrency)}
                    </span>
                    <span className="w-10 text-right text-xs font-medium tabular-nums text-ink-muted-48">
                      {pctLabel}
                    </span>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </Card>
  );
}
