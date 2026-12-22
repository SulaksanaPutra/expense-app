"use client";

import * as React from "react";
import { EmptyState } from "@/components/ui/empty-state";

export interface ExpensesMobileEmptyStateProps {
  loadError: string | null;
  hasActiveFilters: boolean;
  hasGroups: boolean;
  activeGroupName: string | null;
  cycleLabel: string;
  onRetry?: () => void;
  onResetFilters?: () => void;
  onOpenAddExpense?: () => void;
}

export function ExpensesMobileEmptyState({
  loadError,
  hasActiveFilters,
  hasGroups,
  activeGroupName,
  cycleLabel,
}: ExpensesMobileEmptyStateProps): React.ReactElement {
  if (loadError) {
    return (
      <div className="px-4 py-10 text-center">
        <EmptyState
          id="expenses-mobile-empty-error"
          aria-label="Unable to load expenses"
          title="Unable to load expenses"
          description={loadError}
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
      />
    </div>
  );
}
