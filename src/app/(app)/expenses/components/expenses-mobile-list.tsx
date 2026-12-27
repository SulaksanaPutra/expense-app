"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { ListExpensesRequest } from "@/dto/expenses";
import type { SelectOptionProps } from "@/components/ui/select";

import * as React from "react";
import { Pagination } from "@/components/ui/pagination";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupDebtResource } from "@/dto/group-debts";
import { formatMinorUnits } from "@/utils/money";
import { ExpensesMobileCard } from "@/app/(app)/expenses/components/expenses-mobile-card";
import { ExpensesMobileDialogs } from "@/app/(app)/expenses/components/expenses-mobile-dialogs";
import { ExpensesMobileEmptyState } from "@/app/(app)/expenses/components/expenses-mobile-empty-state";
import { ExpensesMobileHeader } from "@/app/(app)/expenses/components/expenses-mobile-header";
import {
  getExpensePermissions,
  isGroupSettledForUser,
  matchesExpenseCategory,
} from "@/app/(app)/expenses/utils/expenses-rollup";

const MOBILE_QUICK_CATEGORIES = [
  "Groceries",
  "Utilities",
  "Dining",
  "Travel",
] as const;

export interface ExpensesMobileListProps {
  isLoading?: boolean;
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  activeCycle: string;
  cycleShortLabel: string;
  cycleLabel: string;
  activeGroupName?: string | null;
  loadError?: string | null;
  cycleScopedExpenses: ExpenseResource[];
  paginatedExpenses: ExpenseResource[];
  initialGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay?: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupResource["currentUserRole"];
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      avatarUrl?: string | null;
      status: GroupMemberResource["status"];
    }>;
  }[];
  balances: GroupBalanceResource[];
  currentUserId: string;
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  searchQuery: string;
  hasActiveFilters: boolean;
  highlightedExpenseId: string | null;
  currentPage: number;
  totalPages: number;
  totalFilteredItems: number;
  pageSize: number;
  settleableDebts: GroupDebtResource[];
  onCategoryChange: (cat: string) => void;
  onCycleChange: (nextCycle: string) => void;
  onOwnershipChange: (nextOwnership: string) => void;
  onStatusChange: (nextStatus: string) => void;
  onSortChange: (nextSort: string) => void;
  onClearSearch: () => void;
  onResetFilters: () => void;
  onRetry?: () => void;
  onPageChange: (page: number) => void;
  onExportCsv: () => void;
  onOpenAddExpense: () => void;
  onInspectExpense: (exp: ExpenseResource) => void;
  onEditExpense: (exp: ExpenseResource) => void;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  onSettleDebtKey: (debtKey: string) => void;
}

export function ExpensesMobileList({
  isLoading = false,
  kpi,
  activeCycle,
  cycleShortLabel,
  cycleLabel,
  activeGroupName = null,
  loadError = null,
  cycleScopedExpenses,
  paginatedExpenses,
  initialGroups,
  balances,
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
  onCycleChange,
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
    React.useState<ExpenseResource | null>(null);

  const groupNameById = React.useMemo(
    () => new Map(initialGroups.map((g) => [g.id, g.name])),
    [initialGroups],
  );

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

  const categoryOptions = React.useMemo<SelectOptionProps[]>(() => {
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
    return [
      { value: "all", label: "All" },
      ...list.map((cat) => ({ value: cat, label: cat })),
    ];
  }, [cycleScopedExpenses, selectedCategory]);

  const activeFilterCount =
    (selectedCategory !== "all" ? 1 : 0) +
    (ownershipFilter !== "all" ? 1 : 0) +
    (statusFilter !== "all" ? 1 : 0) +
    (sortBy !== "date-desc" ? 1 : 0);

  const getRowPermissions = React.useCallback(
    (exp: ExpenseResource) => {
      const expGroup = initialGroups.find((g) => g.id === exp.groupId);
      const { canEdit, canLogAdjustment } = getExpensePermissions({
        expense: exp,
        group: expGroup,
        currentUserId,
      });
      const groupDebts = settleableDebts.filter(
        (d) => d.groupId === exp.groupId,
      );
      const preferredDebt =
        groupDebts.length > 0
          ? (groupDebts.find(
              (d) =>
                (d.payerId === currentUserId && d.recipientId === exp.paidBy) ||
                (d.recipientId === currentUserId && d.payerId === exp.paidBy),
            ) ?? groupDebts[0])
          : null;
      return { canModify: canEdit, canAdjust: canLogAdjustment, preferredDebt };
    },
    [currentUserId, initialGroups, settleableDebts],
  );

  const handleOpenDetails = (exp: ExpenseResource) => {
    const { canModify, canAdjust, preferredDebt } = getRowPermissions(exp);
    if (!canModify && !canAdjust && !preferredDebt) {
      onInspectExpense(exp);
      return;
    }
    setActionExpense(exp);
  };

  const actionPermissions = actionExpense
    ? getRowPermissions(actionExpense)
    : null;

  return (
    <div
      data-testid="expenses-mobile-list"
      className="flex flex-col gap-3.5 tabular-nums lg:hidden"
    >
      <ExpensesMobileHeader
        kpi={kpi}
        monthShort={monthShort}
        netDisplay={netDisplay}
        netColorClass={netColorClass}
        activeFilterCount={activeFilterCount}
        searchQuery={searchQuery}
        onOpenFilterDialog={() => setFilterDialogOpen(true)}
        onAddExpense={onOpenAddExpense}
        onClearSearch={onClearSearch}
      />

      <section
        aria-label="Mobile expenses ledger"
        data-tour="expenses-table"
        className="motion-table-swap overflow-hidden rounded-panel border border-hairline bg-surface-container-lowest"
      >
        {isLoading ? (
          <div
            data-testid="expenses-mobile-loading"
            role="status"
            aria-label="Loading expenses"
            className="divide-y divide-divider-soft"
          >
            {[0, 1, 2, 3].map((card) => (
              <div key={card} className="flex flex-col gap-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-hairline" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="h-3.5 w-32 max-w-full animate-pulse rounded-full bg-hairline" />
                      <div className="h-3 w-24 max-w-full animate-pulse rounded-full bg-hairline/70" />
                    </div>
                  </div>
                  <div className="shrink-0 space-y-1.5 text-right">
                    <div className="ml-auto h-3.5 w-14 animate-pulse rounded-full bg-hairline" />
                    <div className="ml-auto h-3 w-16 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <div className="h-5 w-16 animate-pulse rounded-pill bg-surface-container-low" />
                    <div className="h-5 w-14 animate-pulse rounded-pill bg-surface-container-low" />
                  </div>
                  <div className="h-4 w-12 animate-pulse rounded-full bg-hairline/70" />
                </div>
              </div>
            ))}
          </div>
        ) : paginatedExpenses.length === 0 ? (
          <ExpensesMobileEmptyState
            loadError={loadError}
            hasActiveFilters={hasActiveFilters}
            hasGroups={initialGroups.length > 0}
            activeGroupName={activeGroupName}
            cycleLabel={cycleLabel}
            onRetry={onRetry}
            onResetFilters={onResetFilters}
            onOpenAddExpense={onOpenAddExpense}
          />
        ) : (
          <div className="divide-y divide-divider-soft md:grid md:grid-cols-2 md:gap-3 md:divide-y-0 md:p-3">
            {paginatedExpenses.map((exp) => (
              <ExpensesMobileCard
                key={exp.id}
                expense={exp}
                groupName={groupNameById.get(exp.groupId) ?? "Group"}
                currentUserId={currentUserId}
                isSettled={isGroupSettledForUser(
                  exp.groupId,
                  currentUserId,
                  balances,
                  settleableDebts,
                )}
                isHighlighted={highlightedExpenseId === exp.id}
                onOpenDetails={handleOpenDetails}
              />
            ))}
          </div>
        )}
      </section>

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

      <ExpensesMobileDialogs
        activeCycle={activeCycle}
        cycleShortLabel={cycleShortLabel}
        cycleLabel={cycleLabel}
        filterDialogOpen={filterDialogOpen}
        onCloseFilterDialog={() => setFilterDialogOpen(false)}
        selectedCategory={selectedCategory}
        categoryOptions={categoryOptions}
        ownershipFilter={ownershipFilter}
        statusFilter={statusFilter}
        sortBy={sortBy}
        onCategoryChange={onCategoryChange}
        onCycleChange={onCycleChange}
        onOwnershipChange={onOwnershipChange}
        onStatusChange={onStatusChange}
        onSortChange={onSortChange}
        onResetFilters={onResetFilters}
        onExportCsv={onExportCsv}
        actionExpense={actionExpense}
        actionGroupName={
          actionExpense
            ? (groupNameById.get(actionExpense.groupId) ?? "Group")
            : undefined
        }
        actionPermissions={actionPermissions}
        onCloseActionDialog={() => setActionExpense(null)}
        onInspectExpense={onInspectExpense}
        onEditExpense={onEditExpense}
        onAdjustExpense={onAdjustExpense}
        onSettleDebtKey={onSettleDebtKey}
        onRequestDeleteExpense={onRequestDeleteExpense}
      />
    </div>
  );
}
