"use client";

import * as React from "react";
import {
  Check,
  ChevronDown,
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
import { Button, Card, Select } from "@/components/ui";
import type { SelectOption } from "@/components/ui";
import type { ExpenseResource } from "@/dto/expenses";
import { cn } from "@/utils/cn";
import {
  matchesExpenseCategory,
  type ExpenseOwnershipFilter,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
} from "./useExpensesLedger";

const MAX_VISIBLE_CATEGORY_PILLS = 4;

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
  filteredCount: number;
  cycleScopedExpenses: ExpenseResource[];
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
  onResetFilters: () => void;
}

export function ExpensesFilterBar({
  transactionCount,
  filteredCount,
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
  onResetFilters,
}: ExpensesFilterBarProps) {
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const moreMenuRef = React.useRef<HTMLDivElement | null>(null);
  const moreButtonRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!moreMenuOpen) return;

    const menuEl = moreMenuRef.current?.querySelector<HTMLElement>('[role="menu"]');
    if (menuEl) {
      const checkedItem = menuEl.querySelector<HTMLElement>(
        '[role="menuitemradio"][aria-checked="true"]',
      );
      const firstItem = menuEl.querySelector<HTMLElement>('[role="menuitemradio"]');
      (checkedItem ?? firstItem)?.focus();
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(event.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMoreMenuOpen(false);
        moreButtonRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const menu = moreMenuRef.current?.querySelector<HTMLElement>('[role="menu"]');
        if (!menu) return;
        const items = Array.from(
          menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
        );
        if (items.length === 0) return;
        event.preventDefault();
        const activeIdx = items.indexOf(document.activeElement as HTMLElement);
        const nextIdx =
          event.key === "ArrowDown"
            ? activeIdx === -1
              ? 0
              : (activeIdx + 1) % items.length
            : activeIdx === -1
              ? items.length - 1
              : (activeIdx - 1 + items.length) % items.length;
        items[nextIdx]?.focus();
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreMenuOpen]);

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

  return (
    <>
      <Card
        variant="section"
        padding="sm"
        data-tour="expenses-filters"
        className="flex flex-col gap-3 2xl:flex-row 2xl:items-center 2xl:justify-between 2xl:gap-4"
      >
        <div
          role="group"
          aria-label="Filter by category"
          className="flex flex-wrap items-center gap-2 2xl:min-w-0 2xl:flex-nowrap"
        >
          <Button
            id="expenses-category-filter-all"
            type="button"
            size="sm"
            variant={selectedCategory === "all" ? "primary" : "secondary"}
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
                aria-pressed={isSelected}
                onClick={() =>
                  onCategoryChange(isSelected ? "all" : cat.value)
                }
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

          {overflowCategoryPills.length > 0 && (
            <div ref={moreMenuRef} className="relative shrink-0">
              <Button
                ref={moreButtonRef}
                id="expenses-category-filter-more"
                type="button"
                size="sm"
                variant={selectedOverflowCategory ? "primary" : "secondary"}
                aria-label={
                  selectedOverflowCategory
                    ? `${selectedOverflowCategory.label} (+${overflowCategoryPills.length} more categories)`
                    : `+${overflowCategoryPills.length} more categories`
                }
                aria-haspopup="menu"
                aria-expanded={moreMenuOpen}
                aria-controls="expenses-category-more-menu"
                onClick={() => setMoreMenuOpen((prev) => !prev)}
                className={cn(
                  "h-8 gap-1.5 whitespace-nowrap px-3 text-xs motion-transition-interactive motion-press-pill",
                  selectedOverflowCategory && "motion-pill-pop",
                )}
              >
                {selectedOverflowCategory ? (
                  <>
                    <selectedOverflowCategory.icon
                      className="h-3.5 w-3.5 shrink-0 text-on-primary"
                      aria-hidden={true}
                    />
                    <span>{selectedOverflowCategory.label}</span>
                  </>
                ) : (
                  <span>+{overflowCategoryPills.length} more</span>
                )}
                <ChevronDown
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
                    moreMenuOpen && "rotate-180",
                  )}
                  aria-hidden="true"
                />
              </Button>

              {moreMenuOpen && (
                <div
                  id="expenses-category-more-menu"
                  role="menu"
                  aria-label="More categories"
                  className="motion-popover-in absolute left-0 top-full z-30 mt-2 w-52 overflow-hidden rounded-card border border-hairline bg-surface-container-lowest p-1.5 shadow-xl"
                >
                  {overflowCategoryPills.map((cat) => {
                    const Icon = cat.icon;
                    const isSelected =
                      selectedCategory.toLowerCase() ===
                      cat.value.toLowerCase();
                    return (
                      <Button
                        key={cat.value}
                        id={`expenses-category-filter-${cat.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                        type="button"
                        variant="ghost"
                        size="sm"
                        role="menuitemradio"
                        aria-label={cat.label}
                        aria-checked={isSelected}
                        onClick={() => {
                          onCategoryChange(isSelected ? "all" : cat.value);
                          setMoreMenuOpen(false);
                        }}
                        className={cn(
                          "h-auto w-full justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-xs font-medium",
                          isSelected
                            ? "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
                            : "text-on-surface hover:bg-surface-pearl",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Icon
                            className={cn("h-3.5 w-3.5 shrink-0", cat.iconColor)}
                            aria-hidden={true}
                          />
                          <span className="truncate">{cat.label}</span>
                        </span>
                        {isSelected && (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-primary"
                            aria-hidden="true"
                          />
                        )}
                      </Button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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

        <div className="hidden h-5 w-px shrink-0 bg-divider-soft 2xl:block" aria-hidden="true" />

        <div
          data-testid="expenses-filter-controls"
          className="flex flex-wrap items-center gap-2 2xl:shrink-0 2xl:flex-nowrap"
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
            className="!h-8 whitespace-nowrap !px-3 text-xs motion-transition-interactive motion-press-pill"
            containerClassName="w-full sm:w-auto"
          />
        </div>
      </Card>

      {(selectedCategory !== "all" ||
        ownershipFilter !== "all" ||
        statusFilter !== "all" ||
        searchQuery.trim() !== "") && (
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
      )}
    </>
  );
}
