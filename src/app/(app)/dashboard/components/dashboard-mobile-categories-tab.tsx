"use client";
import type { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";

import * as React from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { TabPanel } from "@/components/ui/segmented-control";
import { formatMinorUnits } from "@/utils/money";
import { getCategoryColor } from "@/app/(app)/dashboard/utils/dashboard-formatters";

export interface DashboardMobileCategoriesTabProps {
  active: boolean;
  isDesktop: boolean;
  kpi: ReturnType<typeof computeDashboardKpiSummary>;
  cycleLabel: string;
  cycleRangePill: string;
  buildNavHref: (path: string) => string;
}

export function DashboardMobileCategoriesTab({
  active,
  isDesktop,
  kpi,
  cycleLabel,
  cycleRangePill,
  buildNavHref,
}: DashboardMobileCategoriesTabProps) {
  return (
    <TabPanel
      active={active}
      tabId="mobile-insights-tab-categories"
      data-testid={!isDesktop ? "category-breakdown-card" : undefined}
      className="space-y-2.5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-ink-muted-48 tabular-nums">
          {formatMinorUnits(kpi.totalGroupExpensesCents, kpi.displayCurrency)}{" "}
          total
        </span>
        <Badge tone="neutral" size="sm" className="tabular-nums">
          {cycleRangePill}
        </Badge>
      </div>

      {kpi.categoryTotals.length === 0 ? (
        <EmptyState
          title="No expenses in this period"
          description={`No expenses logged in ${cycleLabel} yet.`}
          className="max-w-none rounded-panel border border-divider-soft bg-surface-pearl p-3"
        />
      ) : (
        <div className="space-y-2">
          {kpi.categoryTotals.slice(0, 6).map((cat, idx) => {
            const pct =
              kpi.totalGroupExpensesCents > 0
                ? Math.round(
                    (cat.amountCents / kpi.totalGroupExpensesCents) * 100,
                  )
                : 0;
            const pctLabel =
              cat.amountCents > 0 &&
              kpi.totalGroupExpensesCents > 0 &&
              pct === 0
                ? "<1%"
                : `${pct}%`;
            const baseHref = buildNavHref("/expenses");
            const sep = baseHref.includes("?") ? "&" : "?";
            const catHref = `${baseHref}${sep}cat=${encodeURIComponent(cat.category)}`;
            const catSlug = cat.category
              .toLowerCase()
              .replace(/[^a-z0-9]+/g, "-");
            const formattedCatAmount = formatMinorUnits(
              cat.amountCents,
              kpi.displayCurrency,
            );

            return (
              <Link
                key={cat.category}
                id={`mobile-category-link-${catSlug}-${idx}`}
                href={catHref}
                aria-label={`View ${cat.category} expenses (${formattedCatAmount}, ${pctLabel})`}
                className="flex items-center justify-between gap-3 rounded-panel border border-divider-soft bg-surface-pearl p-3 transition-colors hover:border-outline-variant"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: getCategoryColor(cat.category, idx),
                    }}
                  />
                  <span className="truncate text-xs font-semibold text-ink">
                    {cat.category}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2.5 tabular-nums">
                  <span className="text-xs font-semibold text-ink">
                    {formattedCatAmount}
                  </span>
                  <span className="w-9 text-right text-label-sm font-medium text-ink-muted-48">
                    {pctLabel}
                  </span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </TabPanel>
  );
}
