"use client";

import * as React from "react";
import {
  Film,
  Home,
  Package,
  Plane,
  ShoppingBag,
  Tag,
  Utensils,
  X,
  Zap,
} from "lucide-react";
import { Badge, Button, Card, Select } from "@/components/ui";
import type { SelectOption } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  matchesExpenseCategory,
  type ExpenseLedgerRecord,
  type ExpenseOwnershipFilter,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
} from "@/lib/expenses/ledger";

const QUICK_FILTER_CATEGORIES = [
  { value: "Groceries", label: "Groceries", icon: ShoppingBag, iconColor: "text-emerald-600" },
  { value: "Utilities", label: "Utilities", icon: Zap, iconColor: "text-primary" },
  { value: "Dining", label: "Dining", icon: Utensils, iconColor: "text-amber-600" },
  { value: "Travel", label: "Travel", icon: Plane, iconColor: "text-violet-600" },
] as const;

export function getExpenseCategoryVisual(category: string): {
  Icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  iconColor: string;
} {
  const lower = category.trim().toLowerCase();
  if (lower.includes("grocer") || lower.includes("food")) {
    return { Icon: ShoppingBag, iconColor: "text-emerald-600" };
  }
  if (lower.includes("rent")) {
    return { Icon: Home, iconColor: "text-teal-600" };
  }
  if (lower.includes("utilit") || lower.includes("hous")) {
    return { Icon: Zap, iconColor: "text-primary" };
  }
  if (lower.includes("dining") || lower.includes("restaurant") || lower.includes("coffee")) {
    return { Icon: Utensils, iconColor: "text-amber-600" };
  }
  if (lower.includes("travel") || lower.includes("fuel") || lower.includes("trip")) {
    return { Icon: Plane, iconColor: "text-violet-600" };
  }
  if (lower.includes("entertain")) {
    return { Icon: Film, iconColor: "text-pink-600" };
  }
  if (lower.includes("suppl") || lower.includes("misc")) {
    return { Icon: Package, iconColor: "text-slate-600" };
  }
  return { Icon: Tag, iconColor: "text-outline" };
}

const OWNERSHIP_OPTIONS: SelectOption[] = [
  { value: "all", label: "All Expenses" },
  { value: "paid-by-me", label: "Paid by Me" },
  { value: "split-with-me", label: "Split with Me" },
];

const STATUS_OPTIONS: SelectOption[] = [
  { value: "all", label: "All" },
  { value: "settled", label: "Settled" },
  { value: "pending", label: "Pending" },
];

const SORT_OPTIONS: SelectOption[] = [
  { value: "date-desc", label: "Date (Newest)" },
  { value: "date-asc", label: "Date (Oldest)" },
  { value: "amount-desc", label: "Amount (Highest)" },
  { value: "amount-asc", label: "Amount (Lowest)" },
  { value: "share-desc", label: "Your Share (Highest)" },
];

export interface ExpensesFilterBarProps {
  transactionCount: number;
  cycleScopedExpenses: ExpenseLedgerRecord[];
  selectedCategory: string;
  ownershipFilter: ExpenseOwnershipFilter;
  statusFilter: ExpenseStatusFilter;
  sortBy: ExpenseSortOption;
  searchQuery: string;
  onCategoryChange: (cat: string) => void;
  onOwnershipChange: (nextOwnership: string) => void;
  onStatusChange: (nextStatus: string) => void;
  onSortChange: (nextSort: string) => void;
  onClearSearch: () => void;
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
  onClearSearch,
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
      icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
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

  const isCustomSelectedCategory =
    selectedCategory !== "all" &&
    !categoryFilterPills.some(
      (c) => c.value.toLowerCase() === selectedCategory.toLowerCase(),
    );

  return (
    <>
      <Card
        variant="section"
        padding="sm"
        data-tour="expenses-filters"
        className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between"
      >
        <div
          role="group"
          aria-label="Filter by category"
          className="flex flex-wrap items-center gap-2"
        >
          <Button
            id="expenses-category-filter-all"
            type="button"
            size="sm"
            variant={selectedCategory === "all" ? "primary" : "secondary"}
            onClick={() => onCategoryChange("all")}
            className={cn(
              "h-8 whitespace-nowrap px-2.5 text-xs tabular-nums motion-transition-interactive motion-press-pill",
              selectedCategory === "all" && "motion-pill-pop",
            )}
          >
            All ({transactionCount})
          </Button>
          {categoryFilterPills.map((cat) => {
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
                onClick={() =>
                  onCategoryChange(isSelected ? "all" : cat.value)
                }
                className={cn(
                  "h-8 gap-1.5 whitespace-nowrap px-3 text-xs motion-transition-interactive motion-press-pill",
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
          {isCustomSelectedCategory && (
            <Button
              id="expenses-category-filter-custom"
              type="button"
              size="sm"
              variant="primary"
              onClick={() => onCategoryChange("all")}
              className="h-8 gap-1.5 whitespace-nowrap px-2.5 text-xs motion-transition-interactive motion-press-pill motion-pill-pop"
            >
              <span>{selectedCategory}</span>
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </Button>
          )}
        </div>

        <div
          data-testid="expenses-filter-controls"
          className="flex flex-wrap items-center gap-2"
        >
          <Select
            id="expenses-ownership-filter-select"
            aria-label="Ownership"
            variant="pill-select"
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
            className="!h-8 whitespace-nowrap !px-3 text-xs motion-transition-interactive motion-press-pill"
            containerClassName="w-full sm:w-auto"
          />

          <Select
            id="expenses-status-filter-select"
            aria-label="Status"
            variant="pill-select"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={onStatusChange}
            selectedLabel={
              <span>
                <span className="font-normal text-outline">Status: </span>
                <span className="font-semibold text-on-surface">
                  {statusLabel}
                </span>
              </span>
            }
            className="!h-8 whitespace-nowrap !px-3 text-xs motion-transition-interactive motion-press-pill"
            containerClassName="w-full sm:w-auto"
          />

          <Select
            id="expenses-sort-filter-select"
            aria-label="Sort"
            variant="pill-select"
            options={SORT_OPTIONS}
            value={sortBy}
            onChange={onSortChange}
            selectedLabel={
              <span>
                <span className="font-normal text-outline">Sort: </span>
                <span className="font-semibold text-on-surface">
                  {sortLabel}
                </span>
              </span>
            }
            className="!h-8 whitespace-nowrap !px-3 text-xs"
            containerClassName="w-full sm:w-auto"
          />
        </div>
      </Card>

      {searchQuery.trim() && (
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="info" size="md">
            Search: &ldquo;{searchQuery.trim()}&rdquo;
          </Badge>
          <Button
            id="expenses-clear-search-btn"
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
