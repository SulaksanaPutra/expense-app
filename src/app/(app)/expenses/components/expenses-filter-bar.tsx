"use client";
import type { ListExpensesRequest } from "@/dto/expenses";

import * as React from "react";
import { RotateCcw, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FilterPopover } from "@/components/ui/filter-popover";
import { Select } from "@/components/ui/select";
import type { ExpenseResource } from "@/dto/expenses";
import { cn } from "@/utils/cn";
import { ExpensesCategoryOverflowMenu } from "@/app/(app)/expenses/components/expenses-category-overflow-menu";
import {
  getExpenseCategoryVisual,
  OWNERSHIP_OPTIONS,
  QUICK_FILTER_CATEGORIES,
  SORT_OPTIONS,
  STATUS_OPTIONS,
} from "@/app/(app)/expenses/utils/expenses-category-visuals";
import { matchesExpenseCategory } from "@/app/(app)/expenses/utils/expenses-rollup";

const MAX_VISIBLE_CATEGORY_PILLS = 4;

export interface ExpensesFilterBarProps {
  transactionCount: number;
  cycleScopedExpenses: ExpenseResource[];
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  searchQuery: string;
  onCategoryChange: (cat: string) => void;
  onOwnershipChange: (nextOwnership: string) => void;
  onStatusChange: (nextStatus: string) => void;
  onSortChange: (nextSort: string) => void;
  onResetFilters: () => void;
}

export function ExpensesFilterBar({
  transactionCount,
  cycleScopedExpenses,
  selectedCategory,
  ownershipFilter,
  statusFilter,
  sortBy,
  searchQuery,
  onCategoryChange,
  onOwnershipChange,
  onStatusChange,
  onSortChange,
  onResetFilters,
}: ExpensesFilterBarProps) {
  const ownershipLabel =
    OWNERSHIP_OPTIONS.find((o) => o.value === ownershipFilter)?.label ??
    "All Expenses";
  const statusLabel =
    STATUS_OPTIONS.find((o) => o.value === statusFilter)?.label ?? "All";
  const sortLabel =
    SORT_OPTIONS.find((o) => o.value === sortBy)?.label ?? "Date (Newest)";

  const categoryFilterPills = React.useMemo(() => {
    const pills: Array<{
      value: string;
      label: string;
      icon: React.ComponentType<{
        className?: string;
        "aria-hidden"?: boolean;
      }>;
      iconColor: string;
    }> = [...QUICK_FILTER_CATEGORIES];
    const seenLower = new Set(pills.map((p) => p.value.toLowerCase()));
    for (const exp of cycleScopedExpenses) {
      const cat = exp.category.trim();
      if (!cat) continue;
      const catLower = cat.toLowerCase();
      if (seenLower.has(catLower)) continue;
      const coveredByQuick = QUICK_FILTER_CATEGORIES.some((q) =>
        matchesExpenseCategory(cat, q.value),
      );
      if (coveredByQuick) continue;
      seenLower.add(catLower);
      const visual = getExpenseCategoryVisual(cat);
      pills.push({
        value: cat,
        label: cat,
        icon: visual.Icon,
        iconColor: visual.iconColor,
      });
    }
    return pills;
  }, [cycleScopedExpenses]);

  const visibleCategoryPills = React.useMemo(
    () => categoryFilterPills.slice(0, MAX_VISIBLE_CATEGORY_PILLS),
    [categoryFilterPills],
  );
  const overflowCategoryPills = React.useMemo(
    () => categoryFilterPills.slice(MAX_VISIBLE_CATEGORY_PILLS),
    [categoryFilterPills],
  );

  const selectedOverflowCategory = React.useMemo(
    () =>
      overflowCategoryPills.find(
        (c) => c.value.toLowerCase() === selectedCategory.toLowerCase(),
      ) ?? null,
    [overflowCategoryPills, selectedCategory],
  );

  const isCustomSelectedCategory =
    selectedCategory !== "all" &&
    !categoryFilterPills.some(
      (c) => c.value.toLowerCase() === selectedCategory.toLowerCase(),
    );

  const activeControlFiltersCount =
    (ownershipFilter !== "all" ? 1 : 0) + (statusFilter !== "all" ? 1 : 0);

  const hasActiveFilters =
    selectedCategory !== "all" ||
    ownershipFilter !== "all" ||
    statusFilter !== "all" ||
    searchQuery.trim().length > 0;

  const renderSelectControls = (idSuffix: string, fullWidth: boolean) => (
    <>
      <Select
        id={`expenses-ownership-filter-select${idSuffix}`}
        aria-label="Ownership"
        variant="pill-select"
        size="sm"
        options={OWNERSHIP_OPTIONS}
        value={ownershipFilter}
        onChange={onOwnershipChange}
        selectedLabel={
          <span>
            <span className="font-normal text-outline">Ownership: </span>
            <span className="font-semibold text-on-surface">
              {ownershipLabel}
            </span>
          </span>
        }
        className="whitespace-nowrap text-xs motion-transition-interactive motion-press-pill"
        containerClassName={fullWidth ? "w-full" : "shrink-0"}
      />

      <Select
        id={`expenses-status-filter-select${idSuffix}`}
        aria-label="Status"
        variant="pill-select"
        size="sm"
        options={STATUS_OPTIONS}
        value={statusFilter}
        onChange={onStatusChange}
        selectedLabel={
          <span>
            <span className="font-normal text-outline">Status: </span>
            <span className="font-semibold text-on-surface">{statusLabel}</span>
          </span>
        }
        className="whitespace-nowrap text-xs motion-transition-interactive motion-press-pill"
        containerClassName={fullWidth ? "w-full" : "shrink-0"}
      />

      <Select
        id={`expenses-sort-filter-select${idSuffix}`}
        aria-label="Sort"
        variant="pill-select"
        size="sm"
        options={SORT_OPTIONS}
        value={sortBy}
        onChange={onSortChange}
        selectedLabel={
          <span>
            <span className="font-normal text-outline">Sort: </span>
            <span className="font-semibold text-on-surface">{sortLabel}</span>
          </span>
        }
        className="whitespace-nowrap text-xs motion-transition-interactive motion-press-pill"
        containerClassName={fullWidth ? "w-full" : "shrink-0"}
      />
    </>
  );

  return (
    <Card
      variant="section"
      padding="sm"
      data-tour="expenses-filters"
      className="flex flex-nowrap items-center justify-between gap-2"
    >
      <div
        id="expenses-category-filter-group"
        role="group"
        aria-label="Filter by category"
        className="flex min-w-0 flex-nowrap items-center gap-1.5"
      >
        <Button
          id="expenses-category-filter-all"
          type="button"
          size="sm"
          variant={selectedCategory === "all" ? "primary" : "secondary"}
          aria-label={`All (${transactionCount})`}
          aria-pressed={selectedCategory === "all"}
          onClick={() => onCategoryChange("all")}
          className={cn(
            "h-8 shrink-0 whitespace-nowrap px-2.5 text-xs tabular-nums motion-transition-interactive motion-press-pill",
            selectedCategory === "all" && "motion-pill-pop",
          )}
        >
          All ({transactionCount})
        </Button>
        {visibleCategoryPills.map((cat) => {
          const Icon = cat.icon;
          const isSelected =
            selectedCategory.toLowerCase() === cat.value.toLowerCase();
          return (
            <Button
              key={cat.value}
              id={`expenses-category-filter-${cat.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
              type="button"
              size="sm"
              variant={isSelected ? "primary" : "secondary"}
              aria-label={cat.label}
              aria-pressed={isSelected}
              onClick={() => onCategoryChange(isSelected ? "all" : cat.value)}
              className={cn(
                "h-8 shrink-0 gap-1.5 whitespace-nowrap px-3 text-xs motion-transition-interactive motion-press-pill",
                isSelected && "motion-pill-pop",
              )}
            >
              <Icon
                className={`h-3.5 w-3.5 shrink-0 ${
                  isSelected ? "text-on-primary" : cat.iconColor
                }`}
                aria-hidden={true}
              />
              <span>{cat.label}</span>
            </Button>
          );
        })}

        <ExpensesCategoryOverflowMenu
          overflowCategoryPills={overflowCategoryPills}
          selectedCategory={selectedCategory}
          selectedOverflowCategory={selectedOverflowCategory}
          onCategoryChange={onCategoryChange}
        />

        {isCustomSelectedCategory && (
          <Button
            id="expenses-category-filter-custom"
            type="button"
            size="sm"
            variant="primary"
            aria-label={`Remove ${selectedCategory} filter`}
            onClick={() => onCategoryChange("all")}
            className="h-8 shrink-0 gap-1.5 whitespace-nowrap px-2.5 text-xs motion-transition-interactive motion-press-pill motion-pill-pop"
          >
            <span>{selectedCategory}</span>
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        )}
      </div>

      <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
        <div
          className="hidden h-5 w-px shrink-0 bg-divider-soft 2xl:block"
          aria-hidden="true"
        />

        <div
          data-testid="expenses-filter-controls"
          className="hidden shrink-0 flex-nowrap items-center gap-1.5 2xl:flex"
        >
          {renderSelectControls("", false)}
        </div>

        <FilterPopover
          id="expenses-more-filters-btn"
          testId="expenses-more-filters-btn"
          label="Filters"
          activeCount={activeControlFiltersCount}
          align="right"
          className="2xl:hidden"
        >
          {renderSelectControls("-popover", true)}
        </FilterPopover>

        <Button
          id="expenses-filter-reset"
          data-testid="expenses-filter-reset"
          type="button"
          variant="ghost"
          size="sm"
          leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
          disabled={!hasActiveFilters}
          onClick={onResetFilters}
          className="h-8 shrink-0 whitespace-nowrap"
        >
          Reset
        </Button>
      </div>
    </Card>
  );
}
