"use client";

import * as React from "react";
import {
  CheckCircle2,
  Download,
  Eye,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Dialog,
  Pagination,
  Select,
} from "@/components/ui";
import type { SelectOption } from "@/components/ui";
import { cn } from "@/utils/cn";
import {
  getUserShareCents,
  matchesExpenseCategory,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseOwnershipFilter,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
  type ExpensesKpiSummary,
  type SimplifiedDebtEdge,
} from "@/utils/expense-ledger";
import { formatMinorUnits } from "@/utils/money";
import { getSettlementDebtKey } from "./RecordSettlementModal";

const MOBILE_QUICK_CATEGORIES = [
  "Groceries",
  "Utilities",
  "Dining",
  "Travel",
] as const;

const MOBILE_DATE_FORMATTER = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});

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

function formatMobileDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return MOBILE_DATE_FORMATTER.format(parsed);
}

function formatMobileFxSubtitle(exp: ExpenseLedgerRecord): string | null {
  if (
    exp.originalAmountCents === null ||
    !exp.originalCurrency ||
    exp.originalCurrency === exp.currency
  ) {
    return null;
  }
  const origFormatted = formatMinorUnits(
    exp.originalAmountCents,
    exp.originalCurrency,
  );
  return exp.exchangeRate !== null && exp.exchangeRate !== undefined
    ? `Orig. ${origFormatted} @ ${exp.exchangeRate}`
    : `Orig. ${origFormatted}`;
}

function getCategoryDotColor(category: string): string {
  const lower = category.trim().toLowerCase();
  if (lower.includes("grocer") || lower.includes("food")) {
    return "var(--color-success)";
  }
  if (lower.includes("utilit") || lower.includes("hous")) {
    return "var(--color-primary)";
  }
  if (
    lower.includes("dining") ||
    lower.includes("restaurant") ||
    lower.includes("coffee")
  ) {
    return "var(--color-warning)";
  }
  if (lower.includes("travel") || lower.includes("fuel") || lower.includes("trip")) {
    return "var(--color-secondary)";
  }
  if (lower.includes("rent")) {
    return "var(--color-primary)";
  }
  return "var(--color-outline)";
}

export interface ExpensesMobileListProps {
  kpi: ExpensesKpiSummary;
  cycleShortLabel: string;
  cycleLabel: string;
  activeGroupName?: string | null;
  loadError?: string | null;
  cycleScopedExpenses: ExpenseLedgerRecord[];
  paginatedExpenses: ExpenseLedgerRecord[];
  initialGroups: ExpenseGroupInfo[];
  currentUserId: string;
  selectedCategory: string;
  ownershipFilter: ExpenseOwnershipFilter;
  statusFilter: ExpenseStatusFilter;
  sortBy: ExpenseSortOption;
  searchQuery: string;
  hasActiveFilters: boolean;
  highlightedExpenseId: string | null;
  currentPage: number;
  totalPages: number;
  totalFilteredItems: number;
  pageSize: number;
  settleableDebts: SimplifiedDebtEdge[];
  onCategoryChange: (cat: string) => void;
  onOwnershipChange: (nextOwnership: string) => void;
  onStatusChange: (nextStatus: string) => void;
  onSortChange: (nextSort: string) => void;
  onClearSearch: () => void;
  onResetFilters: () => void;
  onRetry?: () => void;
  onPageChange: (page: number) => void;
  onExportCsv: () => void;
  onOpenAddExpense: () => void;
  onInspectExpense: (exp: ExpenseLedgerRecord) => void;
  onEditExpense: (exp: ExpenseLedgerRecord) => void;
  onRequestDeleteExpense: (exp: ExpenseLedgerRecord) => void;
  onAdjustExpense: (exp: ExpenseLedgerRecord) => void;
  onSettleDebtKey: (debtKey: string) => void;
}

export function ExpensesMobileList({
  kpi,
  cycleShortLabel,
  cycleLabel,
  activeGroupName = null,
  loadError = null,
  cycleScopedExpenses,
  paginatedExpenses,
  initialGroups,
  currentUserId,
  selectedCategory,
  ownershipFilter,
  statusFilter,
  sortBy,
  searchQuery,
  hasActiveFilters,
  highlightedExpenseId,
  currentPage,
  totalPages,
  totalFilteredItems,
  pageSize,
  settleableDebts,
  onCategoryChange,
  onOwnershipChange,
  onStatusChange,
  onSortChange,
  onClearSearch,
  onResetFilters,
  onRetry,
  onPageChange,
  onExportCsv,
  onOpenAddExpense,
  onInspectExpense,
  onEditExpense,
  onRequestDeleteExpense,
  onAdjustExpense,
  onSettleDebtKey,
}: ExpensesMobileListProps) {
  const [filterDialogOpen, setFilterDialogOpen] = React.useState(false);
  const [actionExpense, setActionExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);

  const monthShort = (cycleShortLabel.split(" ")[0] || "MONTH").toUpperCase();
  const netCents = kpi.netSettlementCents;
  const netDisplay =
    netCents > 0
      ? `+${formatMinorUnits(netCents, kpi.displayCurrency)} net`
      : netCents < 0
        ? `-${formatMinorUnits(Math.abs(netCents), kpi.displayCurrency)} net`
        : `${formatMinorUnits(0, kpi.displayCurrency)} net`;

  const netColorClass =
    netCents > 0
      ? "text-emerald-700"
      : netCents < 0
        ? "text-danger"
        : "text-outline";

  const categoryChips = React.useMemo(() => {
    const list: string[] = [...MOBILE_QUICK_CATEGORIES];
    const seen = new Set(list.map((c) => c.toLowerCase()));
    for (const exp of cycleScopedExpenses) {
      const cat = exp.category.trim();
      if (!cat) continue;
      const lower = cat.toLowerCase();
      if (seen.has(lower)) continue;
      const covered = MOBILE_QUICK_CATEGORIES.some((q) =>
        matchesExpenseCategory(cat, q),
      );
      if (covered) continue;
      seen.add(lower);
      list.push(cat);
    }
    if (
      selectedCategory !== "all" &&
      !list.some((c) => c.toLowerCase() === selectedCategory.toLowerCase())
    ) {
      list.push(selectedCategory);
    }
    return list;
  }, [cycleScopedExpenses, selectedCategory]);

  const activeFilterCount =
    (ownershipFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (sortBy !== "date-desc" ? 1 : 0);

  const getExpensePermissions = React.useCallback(
    (exp: ExpenseLedgerRecord) => {
      const expGroup = initialGroups.find((g) => g.id === exp.groupId);
      const currentMember = expGroup?.members.find(
        (m) => m.userId === currentUserId,
      );
      const isActiveMember = currentMember?.status === "ACTIVE";
      const isGroupAdmin =
        isActiveMember && expGroup?.currentUserRole === "ADMIN";
      const isCreator = isActiveMember && exp.createdBy === currentUserId;
      const isGroupArchived = expGroup?.status === "ARCHIVED";
      const canModify =
        !exp.isLocked && !isGroupArchived && (isGroupAdmin || isCreator);
      const canAdjust = exp.isLocked && !isGroupArchived && isActiveMember;
      const groupSettleableDebts = settleableDebts.filter(
        (d) => d.groupId === exp.groupId,
      );
      const preferredDebt =
        groupSettleableDebts.length > 0
          ? (groupSettleableDebts.find(
              (d) =>
                (d.payerId === currentUserId && d.recipientId === exp.paidBy) ||
                (d.recipientId === currentUserId && d.payerId === exp.paidBy),
            ) ?? groupSettleableDebts[0])
          : null;

      return { canModify, canAdjust, preferredDebt };
    },
    [currentUserId, initialGroups, settleableDebts],
  );

  const handleOpenDetails = (exp: ExpenseLedgerRecord) => {
    const { canModify, canAdjust, preferredDebt } = getExpensePermissions(exp);
    if (!canModify && !canAdjust && !preferredDebt) {
      onInspectExpense(exp);
      return;
    }
    setActionExpense(exp);
  };

  const actionPermissions = actionExpense
    ? getExpensePermissions(actionExpense)
    : null;
  const actionFxSubtitle = actionExpense
    ? formatMobileFxSubtitle(actionExpense)
    : null;

  return (
    <div
      data-testid="expenses-mobile-list"
      className="flex flex-col gap-3.5 tabular-nums lg:hidden"
    >
      <header className="flex items-center justify-between gap-2">
        <h1 className="font-display text-headline-lg font-semibold tracking-tight text-on-surface">
          Expenses
        </h1>
      </header>

      {/* Compact Summary Header + Filter Sheet Trigger */}
      <section className="flex items-center justify-between gap-3 rounded-card border border-hairline bg-surface-container-lowest px-4 py-3">
        <div className="min-w-0">
          <p className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            {monthShort} LEDGER · {kpi.transactionCount}{" "}
            {kpi.transactionCount === 1 ? "ITEM" : "ITEMS"}
          </p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-headline-sm font-semibold text-ink tabular-nums">
            <span>
              {formatMinorUnits(kpi.totalGroupExpensesCents, kpi.displayCurrency)}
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
          onClick={() => setFilterDialogOpen(true)}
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

      {/* Horizontal Scrollable Category Filter Chips */}
      <div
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

      {/* Ledger Card Container */}
      <section
        aria-label="Mobile expenses ledger"
        data-tour="expenses-table"
        className="motion-table-swap overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest"
      >
        {paginatedExpenses.length === 0 ? (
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
                    {initialGroups.length === 0
                      ? "Create or join a split group first to start logging shared expenses."
                      : `No expenses logged for ${activeGroupName ?? "all active groups"} in ${cycleLabel}.`}
                  </p>
                  {initialGroups.length > 0 && (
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
        ) : (
          <div className="divide-y divide-divider-soft md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-3">
          {paginatedExpenses.map((exp) => {
            const myShareCents = getUserShareCents(exp, currentUserId);
            const isUserPayer = exp.paidBy === currentUserId;
            const netOwedToUser = isUserPayer
              ? exp.amountCents - myShareCents
              : 0;

            const shareDisplay = isUserPayer
              ? netOwedToUser > 0
                ? `+${formatMinorUnits(netOwedToUser, exp.currency)}`
                : formatMinorUnits(0, exp.currency)
              : myShareCents > 0
                ? `-${formatMinorUnits(myShareCents, exp.currency)}`
                : formatMinorUnits(0, exp.currency);

            const shareColorClass = isUserPayer
              ? netOwedToUser > 0
                ? "text-emerald-700"
                : "text-outline"
              : myShareCents > 0
                ? "text-danger"
                : "text-outline";

            const isActionNeeded =
              !exp.isLocked &&
              !exp.isSettledForUser &&
              !isUserPayer &&
              myShareCents > 0;
            const fxSubtitle = formatMobileFxSubtitle(exp);

            return (
              <article
                key={exp.id}
                data-testid={`expense-mobile-card-${exp.id}`}
                className={cn(
                  "p-3.5 md:rounded-card md:border md:border-hairline",
                  highlightedExpenseId === exp.id && "motion-row-highlight",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      name={exp.payerName}
                      userId={exp.paidBy}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-ink">
                        {exp.description}
                      </p>
                      <p className="truncate text-label-sm font-normal text-outline">
                        {exp.groupName} · {formatMobileDate(exp.expenseDate)}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p className={cn("text-xs font-semibold", shareColorClass)}>
                      {shareDisplay}
                    </p>
                    <p className="text-label-sm font-normal text-outline">
                      Total {formatMinorUnits(exp.amountCents, exp.currency)}
                    </p>
                    {fxSubtitle && (
                      <p className="text-label-sm font-normal text-outline">
                        {fxSubtitle}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge
                      tone="category"
                      size="sm"
                      dot
                      dotColor={getCategoryDotColor(exp.category)}
                    >
                      {exp.category}
                    </Badge>
                    {exp.isLocked ? (
                      <Badge tone="neutral" size="sm" dot>
                        Locked
                      </Badge>
                    ) : exp.isSettledForUser ? (
                      <Badge tone="success" size="sm" dot>
                        Settled
                      </Badge>
                    ) : isActionNeeded ? (
                      <Badge tone="danger" size="sm" dot>
                        Action
                      </Badge>
                    ) : (
                      <Badge tone="warning" size="sm" dot>
                        Pending
                      </Badge>
                    )}
                  </div>

                  <Button
                    id={`expenses-mobile-details-btn-${exp.id}`}
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Details for ${exp.description}`}
                    onClick={() => handleOpenDetails(exp)}
                    className="h-auto shrink-0 px-1.5 py-0.5 text-label-sm font-semibold text-primary hover:bg-transparent hover:text-primary-focus"
                  >
                    Details <span aria-hidden="true">›</span>
                  </Button>
                </div>
              </article>
            );
          })}
          </div>
        )}
      </section>

      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="rounded-panel border border-hairline bg-surface-container-lowest px-4 py-3">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            totalItems={totalFilteredItems}
            pageSize={pageSize}
            itemLabel="expenses"
            onPageChange={onPageChange}
            className="pt-0"
          />
        </div>
      )}

      {/* Mobile Filter & Sort Dialog */}
      <Dialog
        open={filterDialogOpen}
        onClose={() => setFilterDialogOpen(false)}
        title="Filter & Sort Ledger"
        description={`Refine expenses for ${cycleLabel}.`}
        size="sm"
        footer={
          <div className="flex w-full items-center justify-between gap-2">
            <Button
              id="expenses-mobile-filter-reset-btn"
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={onResetFilters}
            >
              Clear all filters
            </Button>
            <Button
              id="expenses-mobile-filter-done-btn"
              type="button"
              variant="primary"
              size="sm"
              onClick={() => setFilterDialogOpen(false)}
            >
              Done
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Select
            id="expenses-mobile-ownership-select"
            label="Ownership"
            options={OWNERSHIP_OPTIONS}
            value={ownershipFilter}
            onChange={onOwnershipChange}
          />
          <Select
            id="expenses-mobile-status-select"
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={onStatusChange}
          />
          <Select
            id="expenses-mobile-sort-select"
            label="Sort By"
            options={SORT_OPTIONS}
            value={sortBy}
            onChange={onSortChange}
          />
          <div className="border-t border-divider-soft pt-3">
            <Button
              id="expenses-mobile-export-csv-btn"
              type="button"
              variant="secondary"
              size="md"
              fullWidth
              leftIcon={<Download className="h-4 w-4 text-outline" aria-hidden="true" />}
              onClick={() => {
                onExportCsv();
                setFilterDialogOpen(false);
              }}
            >
              Export CSV
            </Button>
          </div>
        </div>
      </Dialog>

      {/* Mobile Expense Details / Actions Dialog */}
      <Dialog
        open={actionExpense !== null}
        onClose={() => setActionExpense(null)}
        title={actionExpense?.description ?? "Expense Actions"}
        description={
          actionExpense
            ? `${actionExpense.groupName} · ${formatMobileDate(actionExpense.expenseDate)} · ${formatMinorUnits(actionExpense.amountCents, actionExpense.currency)}${actionFxSubtitle ? ` (${actionFxSubtitle})` : ""}`
            : undefined
        }
        size="sm"
        footer={
          <Button
            id="expenses-mobile-action-close-btn"
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setActionExpense(null)}
          >
            Close
          </Button>
        }
      >
        {actionExpense && actionPermissions && (
          <div className="flex flex-col gap-2">
            <Button
              id="expenses-mobile-action-view-btn"
              type="button"
              variant="secondary"
              size="md"
              fullWidth
              leftIcon={<Eye className="h-4 w-4 text-outline" aria-hidden="true" />}
              onClick={() => {
                const target = actionExpense;
                setActionExpense(null);
                onInspectExpense(target);
              }}
              className="justify-start"
            >
              View Split Details
            </Button>

            {actionPermissions.canModify && (
              <Button
                id="expenses-mobile-action-edit-btn"
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                leftIcon={<Pencil className="h-4 w-4 text-outline" aria-hidden="true" />}
                onClick={() => {
                  const target = actionExpense;
                  setActionExpense(null);
                  onEditExpense(target);
                }}
                className="justify-start"
              >
                Edit Expense
              </Button>
            )}

            {actionPermissions.canAdjust && (
              <Button
                id="expenses-mobile-action-adjust-btn"
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                leftIcon={
                  <RefreshCw className="h-4 w-4 text-outline" aria-hidden="true" />
                }
                onClick={() => {
                  const target = actionExpense;
                  setActionExpense(null);
                  onAdjustExpense(target);
                }}
                className="justify-start"
              >
                Log Adjustment
              </Button>
            )}

            {actionPermissions.preferredDebt && (
              <Button
                id="expenses-mobile-action-settle-btn"
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                leftIcon={
                  <CheckCircle2
                    className="h-4 w-4 text-emerald-600"
                    aria-hidden="true"
                  />
                }
                onClick={() => {
                  const debtKey = getSettlementDebtKey(
                    actionPermissions.preferredDebt!,
                  );
                  setActionExpense(null);
                  onSettleDebtKey(debtKey);
                }}
                className="justify-start"
              >
                Settle Group Balance
              </Button>
            )}

            {actionPermissions.canModify && (
              <Button
                id="expenses-mobile-action-delete-btn"
                type="button"
                variant="danger-soft"
                size="md"
                fullWidth
                leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  const target = actionExpense;
                  setActionExpense(null);
                  onRequestDeleteExpense(target);
                }}
                className="mt-1 justify-start"
              >
                Delete Expense
              </Button>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
