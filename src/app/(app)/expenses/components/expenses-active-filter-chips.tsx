"use client";
import type { ListExpensesRequest } from "@/dto/expenses";

import * as React from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/Button";

export interface ExpensesActiveFilterChipsProps {
  transactionCount: number;
  filteredCount: number;
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  ownershipLabel: string;
  statusLabel: string;
  searchQuery: string;
  onCategoryChange: (cat: string) => void;
  onOwnershipChange: (nextOwnership: string) => void;
  onStatusChange: (nextStatus: string) => void;
  onClearSearch: () => void;
  onResetFilters: () => void;
}

export function ExpensesActiveFilterChips({
  transactionCount,
  filteredCount,
  selectedCategory,
  ownershipFilter,
  statusFilter,
  ownershipLabel,
  statusLabel,
  searchQuery,
  onCategoryChange,
  onOwnershipChange,
  onStatusChange,
  onClearSearch,
  onResetFilters,
}: ExpensesActiveFilterChipsProps) {
  const hasFilters =
    selectedCategory !== "all" ||
    ownershipFilter !== "all" ||
    statusFilter !== "all" ||
    searchQuery.trim() !== "";

  if (!hasFilters) return null;

  return (
    <div
      data-testid="expenses-active-filters"
      className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-hairline bg-surface-pearl/60 px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        {searchQuery.trim() !== "" && (
          <Button
            id="expenses-chip-remove-search"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={`Remove search filter: ${searchQuery.trim()}`}
            onClick={onClearSearch}
            className="h-7 gap-1.5 rounded-pill px-2.5 text-xs"
          >
            <span>Search: &ldquo;{searchQuery.trim()}&rdquo;</span>
            <X className="h-3 w-3 text-outline" aria-hidden="true" />
          </Button>
        )}
        {selectedCategory !== "all" && (
          <Button
            id="expenses-chip-remove-category"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={`Remove category filter: ${selectedCategory}`}
            onClick={() => onCategoryChange("all")}
            className="h-7 gap-1.5 rounded-pill px-2.5 text-xs"
          >
            <span>Category: {selectedCategory}</span>
            <X className="h-3 w-3 text-outline" aria-hidden="true" />
          </Button>
        )}
        {ownershipFilter !== "all" && (
          <Button
            id="expenses-chip-remove-ownership"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={`Remove ownership filter: ${ownershipLabel}`}
            onClick={() => onOwnershipChange("all")}
            className="h-7 gap-1.5 rounded-pill px-2.5 text-xs"
          >
            <span>Ownership: {ownershipLabel}</span>
            <X className="h-3 w-3 text-outline" aria-hidden="true" />
          </Button>
        )}
        {statusFilter !== "all" && (
          <Button
            id="expenses-chip-remove-status"
            type="button"
            variant="secondary"
            size="sm"
            aria-label={`Remove status filter: ${statusLabel}`}
            onClick={() => onStatusChange("all")}
            className="h-7 gap-1.5 rounded-pill px-2.5 text-xs"
          >
            <span>Status: {statusLabel}</span>
            <X className="h-3 w-3 text-outline" aria-hidden="true" />
          </Button>
        )}
        <Button
          id="expenses-clear-all-filters-btn"
          type="button"
          variant="ghost"
          size="sm"
          onClick={onResetFilters}
          className="h-7 px-2.5 text-xs font-semibold text-primary hover:bg-primary/10"
        >
          Clear all filters
        </Button>
      </div>
      <span
        data-testid="expenses-filtered-count"
        className="text-xs font-medium text-outline tabular-nums"
      >
        Showing {filteredCount} of {transactionCount}{" "}
        {transactionCount === 1 ? "expense" : "expenses"}
      </span>
    </div>
  );
}
