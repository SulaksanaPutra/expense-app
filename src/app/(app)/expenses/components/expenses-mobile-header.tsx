"use client";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";

import * as React from "react";
import { Plus, SlidersHorizontal, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatMinorUnits } from "@/utils/money";

export interface ExpensesMobileHeaderProps {
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  monthShort: string;
  netDisplay: string;
  netColorClass: string;
  activeFilterCount: number;
  searchQuery: string;
  onOpenFilterDialog: () => void;
  onAddExpense: () => void;
  onClearSearch: () => void;
}

export function ExpensesMobileHeader({
  kpi,
  monthShort,
  netDisplay,
  netColorClass,
  activeFilterCount,
  searchQuery,
  onOpenFilterDialog,
  onAddExpense,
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
          <p className="text-label-sm font-semibold uppercase tracking-wider text-on-surface-variant">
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
          className="h-11 shrink-0 bg-surface-pearl px-3.5 text-xs font-semibold text-ink sm:h-8 sm:px-3"
        >
          <span>Filter</span>
          {activeFilterCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-label-sm font-semibold text-on-primary tabular-nums">
              {activeFilterCount}
            </span>
          )}
        </Button>
      </section>

      <Button
        id="expenses-mobile-add-btn"
        type="button"
        variant="primary"
        size="md"
        fullWidth
        leftIcon={<Plus className="h-4 w-4" aria-hidden="true" />}
        onClick={onAddExpense}
        aria-label="Add Expense"
      >
        Add Expense
      </Button>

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
