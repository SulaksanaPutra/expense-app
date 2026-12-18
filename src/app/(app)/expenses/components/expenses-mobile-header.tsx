"use client";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";

import * as React from "react";
import { SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";

export interface ExpensesMobileHeaderProps {
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  monthShort: string;
  netDisplay: string;
  netColorClass: string;
  activeFilterCount: number;
  selectedCategory: string;
  categoryChips: string[];
  searchQuery: string;
  onOpenFilterDialog: () => void;
  onCategoryChange: (cat: string) => void;
  onClearSearch: () => void;
}

export function ExpensesMobileHeader({
  kpi,
  monthShort,
  netDisplay,
  netColorClass,
  activeFilterCount,
  selectedCategory,
  categoryChips,
  searchQuery,
  onOpenFilterDialog,
  onCategoryChange,
  onClearSearch,
}: ExpensesMobileHeaderProps) {
  return (
    <>
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-headline-lg font-semibold tracking-tight text-on-surface">
          Expenses
        </h1>
      </header>

      <section className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface-container-lowest px-4 py-3">
        <div className="min-w-0">
          <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            {monthShort} LEDGER · {kpi.transactionCount}{" "}
            {kpi.transactionCount === 1 ? "ITEM" : "ITEMS"}
          </p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-headline-sm font-semibold text-ink tabular-nums">
            <span>
              {formatMinorUnits(
                kpi.totalGroupExpensesCents,
                kpi.displayCurrency,
              )}
            </span>
            <span className={netColorClass}>({netDisplay})</span>
          </p>
        </div>
        <Button
          id="expenses-mobile-filter-btn"
          type="button"
          variant="secondary"
          size="sm"
          leftIcon={
            <SlidersHorizontal
              className="h-3.5 w-3.5 text-primary"
              aria-hidden="true"
            />
          }
          onClick={onOpenFilterDialog}
          className="h-8 shrink-0 bg-surface-pearl px-3 text-xs font-semibold text-ink"
        >
          <span>Filter</span>
          {activeFilterCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-label-sm font-semibold text-on-primary tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </Button>
      </section>

      <div
        id="expenses-mobile-category-filter-group"
        role="group"
        aria-label="Filter by category"
        data-tour="expenses-filters"
        className="flex gap-1.5 overflow-x-auto pb-0.5"
      >
        <Button
          id="expenses-mobile-cat-all-btn"
          type="button"
          size="sm"
          variant={selectedCategory === "all" ? "primary" : "secondary"}
          aria-label={`All (${kpi.transactionCount})`}
          aria-pressed={selectedCategory === "all"}
          onClick={() => onCategoryChange("all")}
          className={cn(
            "h-8 shrink-0 whitespace-nowrap rounded-pill px-3.5 text-xs tabular-nums",
            selectedCategory === "all"
              ? "border-transparent bg-on-surface font-semibold text-surface-container-lowest hover:bg-on-surface"
              : "border-hairline bg-surface-container-lowest font-medium text-on-surface-variant",
          )}
        >
          All ({kpi.transactionCount})
        </Button>
        {categoryChips.map((cat) => {
          const isSelected =
            selectedCategory.toLowerCase() === cat.toLowerCase();
          const catSlug = cat.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          return (
            <Button
              key={cat}
              id={`expenses-mobile-cat-${catSlug}-btn`}
              type="button"
              size="sm"
              variant={isSelected ? "primary" : "secondary"}
              aria-label={cat}
              aria-pressed={isSelected}
              onClick={() => onCategoryChange(isSelected ? "all" : cat)}
              className={cn(
                "h-8 shrink-0 whitespace-nowrap rounded-pill px-3 text-xs",
                isSelected
                  ? "border-transparent bg-on-surface font-semibold text-surface-container-lowest hover:bg-on-surface"
                  : "border-hairline bg-surface-container-lowest font-medium text-on-surface-variant",
              )}
            >
              {cat}
            </Button>
          );
        })}
      </div>

      {searchQuery.trim() && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info" size="md">
            Search: &ldquo;{searchQuery.trim()}&rdquo;
          </Badge>
          <Button
            id="expenses-mobile-clear-search-btn"
            type="button"
            variant="ghost"
            size="sm"
            leftIcon={<X className="h-3.5 w-3.5" aria-hidden="true" />}
            onClick={onClearSearch}
          >
            Clear search
          </Button>
        </div>
      )}
    </>
  );
}
