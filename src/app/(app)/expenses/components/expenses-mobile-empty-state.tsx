"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface ExpensesMobileEmptyStateProps {
  loadError: string | null;
  hasActiveFilters: boolean;
  hasGroups: boolean;
  activeGroupName: string | null;
  cycleLabel: string;
  onRetry?: () => void;
  onResetFilters: () => void;
  onOpenAddExpense: () => void;
}

export function ExpensesMobileEmptyState({
  loadError,
  hasActiveFilters,
  hasGroups,
  activeGroupName,
  cycleLabel,
  onRetry,
  onResetFilters,
  onOpenAddExpense,
}: ExpensesMobileEmptyStateProps) {
  return (
    <div className="px-4 py-10 text-center">
      <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
        {loadError ? (
          <>
            <p className="text-sm font-semibold text-on-surface">
              Unable to load expenses
            </p>
            <p className="text-body-sm text-outline">{loadError}</p>
            {onRetry && (
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <Button
                  id="expenses-mobile-retry-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={onRetry}
                >
                  Retry
                </Button>
              </div>
            )}
          </>
        ) : hasActiveFilters ? (
          <>
            <p className="text-sm font-semibold text-on-surface">
              No matching expenses
            </p>
            <p className="text-body-sm text-outline">
              Try clearing your category, ownership, status, or search filters.
            </p>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              <Button
                id="expenses-mobile-empty-reset-btn"
                type="button"
                variant="secondary"
                size="sm"
                onClick={onResetFilters}
              >
                Clear all filters
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm font-semibold text-on-surface">
              No expenses in this cycle
            </p>
            <p className="text-body-sm text-outline">
              {!hasGroups
                ? "Create or join a split group first to start logging shared expenses."
                : `No expenses logged for ${activeGroupName ?? "all active groups"} in ${cycleLabel}.`}
            </p>
            {hasGroups && (
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <Button
                  id="expenses-mobile-empty-add-btn"
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                  onClick={onOpenAddExpense}
                >
                  Add Expense
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
