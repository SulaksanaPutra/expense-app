"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";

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
}: ExpensesMobileEmptyStateProps): React.ReactElement {
  if (loadError) {
    return (
      <div className="px-4 py-10 text-center">
        <EmptyState
          id="expenses-mobile-empty-error"
          aria-label="Unable to load expenses"
          title="Unable to load expenses"
          description={loadError}
          action={
            onRetry ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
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
            ) : undefined
          }
        />
      </div>
    );
  }

  if (hasActiveFilters) {
    return (
      <div className="px-4 py-10 text-center">
        <EmptyState
          id="expenses-mobile-empty-filtered"
          aria-label="No matching expenses"
          title="No matching expenses"
          description="Try clearing your category, ownership, status, or search filters."
          action={
            <div className="flex flex-wrap items-center justify-center gap-2">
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
          }
        />
      </div>
    );
  }

  return (
    <div className="px-4 py-10 text-center">
      <EmptyState
        id="expenses-mobile-empty-default"
        aria-label="No expenses in this cycle"
        title="No expenses in this cycle"
        description={
          !hasGroups
            ? "Create or join a split group first to start logging shared expenses."
            : `No expenses logged for ${activeGroupName ?? "all active groups"} in ${cycleLabel}.`
        }
        action={
          hasGroups ? (
            <div className="flex flex-wrap items-center justify-center gap-2">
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
          ) : undefined
        }
      />
    </div>
  );
}
