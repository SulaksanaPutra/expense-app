"use client";

import * as React from "react";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import { useIsDesktop } from "@/components/shell/hooks/use-is-desktop";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import { useExpensesClientController } from "@/app/(app)/expenses/hooks/use-expenses-client-controller";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";
import { ExpensesClientModals } from "@/app/(app)/expenses/components/expenses-client-modals";
import { ExpensesDesktopView } from "@/app/(app)/expenses/components/expenses-desktop-view";
import { ExpensesMobileList } from "@/app/(app)/expenses/components/expenses-mobile-list";
import {
  isGroupSettledForUser,
  parseOwnershipParam,
  parseSortParam,
  parseStatusParam,
  stepCycleSlugSafe,
  useExpensesFilters,
  useExpensesLedgerState,
} from "../hooks/use-expenses-ledger";

const PAGE_SIZE = 8;

export interface ExpensesClientProps {
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  initialGroups: Array<{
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
  }>;
  initialExpenses: ExpenseResource[];
  initialBalances?: GroupBalanceResource[];
  initialDebts?: GroupDebtResource[];
  initialCycleSummaries?: GroupCycleSummaryResource[];
  initialPrevCycleSummaries?: GroupCycleSummaryResource[];
  initialSettlements: SettlementResource[];
  initialBillingCycles: BillingCycleResource[];
  initialFxRates?: Readonly<Record<string, number>>;
  initialSummary?: ReturnType<typeof computeExpensesKpiSummary>;
  initialPagination?: NonNullable<ListExpensesResponse["meta"]>["pagination"];
  loadError?: string | null;
}

export function ExpensesClient({
  currentUserId,
  userBaseCurrency,
  personalShareCapCents,
  initialGroups,
  initialExpenses,
  initialBalances = [],
  initialDebts = [],
  initialCycleSummaries = [],
  initialPrevCycleSummaries = [],
  initialSettlements,
  initialBillingCycles,
  initialFxRates,
  initialSummary,
  initialPagination,
  loadError = null,
}: ExpensesClientProps) {
  const isDesktop = useIsDesktop();
  const {
    groups: shellGroups,
    archivedGroupIds,
    activeGroupId,
    activeGroup,
    cycle,
    user: shellUser,
    updateReceiptStorageUsedBytes,
    openAddExpense,
  } = useActiveGroup();

  const {
    searchQuery,
    ownershipFilter,
    statusFilter,
    selectedCategory,
    sortBy,
    currentPage,
    syncQueryParams,
  } = useExpensesFilters();

  const effectiveUserBaseCurrency =
    shellUser?.displayCurrency ?? shellUser?.baseCurrency ?? userBaseCurrency;

  const ledger = useExpensesLedgerState({
    currentUserId,
    initialGroups,
    shellGroups,
    archivedGroupIds,
    initialExpenses,
    initialBalances,
    initialDebts,
    initialCycleSummaries,
    initialPrevCycleSummaries,
    initialSettlements,
    initialBillingCycles,
    initialFxRates,
    initialSummary,
    initialPagination,
    personalShareCapCents,
    activeGroupId,
    cycle,
    searchQuery,
    ownershipFilter,
    statusFilter,
    selectedCategory,
    sortBy,
    currentPage,
    pageSize: PAGE_SIZE,
    effectiveUserBaseCurrency,
  });

  const ctrl = useExpensesClientController({
    currentUserId,
    activeGroupId,
    activeGroup,
    cycle,
    initialGroups: ledger.mergedGroups,
    shellGroups,
    debts: ledger.debts,
    billingCycles: ledger.billingCycles,
    selectedCategory,
    ownershipFilter,
    searchQuery,
    refreshLedger: ledger.refreshLedger,
    triggerExpenseHighlight: ledger.triggerExpenseHighlight,
    setEditedExpenses: ledger.setEditedExpenses,
    setDeletedExpenseIds: ledger.setDeletedExpenseIds,
    setAddedSettlements: ledger.setAddedSettlements,
    setAddedBillingCycles: ledger.setAddedBillingCycles,
    shellUser,
  });

  const totalFilteredItems =
    ledger.pagination?.totalItems ?? ledger.expenses.length;
  const totalPages =
    ledger.pagination?.totalPages ??
    Math.max(1, Math.ceil(totalFilteredItems / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedExpenses = React.useMemo(() => {
    if (ledger.pagination) return ledger.expenses;
    const start = (safePage - 1) * PAGE_SIZE;
    return ledger.expenses.slice(start, start + PAGE_SIZE);
  }, [ledger.expenses, ledger.pagination, safePage]);

  const normalizedActiveGroupId =
    !activeGroupId || activeGroupId === ALL_GROUPS_VALUE ? null : activeGroupId;
  const snapshotGroupName =
    activeGroup?.name ?? ctrl.activeLedgerGroup?.name ?? null;
  const snapshotGroupStatus =
    activeGroup?.status ?? ctrl.activeLedgerGroup?.status ?? null;
  const snapshotUserRole =
    activeGroup?.currentUserRole ?? ctrl.activeLedgerGroup?.currentUserRole ?? null;
  const expensesFilterSummary = React.useMemo(() => {
    const parts: string[] = [];
    if (selectedCategory !== "all") {
      parts.push(`Category: ${selectedCategory}`);
    }
    if (ownershipFilter !== "all") {
      parts.push(`Ownership: ${ownershipFilter}`);
    }
    if (statusFilter !== "all") {
      parts.push(`Status: ${statusFilter}`);
    }
    if (searchQuery.trim()) {
      parts.push(`Search: ${searchQuery.trim()}`);
    }
    if (sortBy !== "date-desc") {
      parts.push(`Sort: ${sortBy}`);
    }
    return parts.length > 0 ? parts.join(" · ") : null;
  }, [ownershipFilter, searchQuery, selectedCategory, sortBy, statusFilter]);
  const expensesSnapshot = React.useMemo<HelperPageSnapshotRequest>(
    () => ({
      pageId: "expenses",
      pathname: "/expenses",
      activeGroupId: normalizedActiveGroupId,
      activeGroupName: snapshotGroupName,
      activeGroupStatus: snapshotGroupStatus,
      currentUserRole: snapshotUserRole,
      cycleSlug: cycle,
      currency: ledger.kpi.displayCurrency,
      isCycleLocked: ctrl.cycleClosed,
      visibleKpis: [
        {
          label: "Total Spent",
          value: formatMinorUnits(
            ledger.kpi.totalGroupExpensesCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "Your Share",
          value: formatMinorUnits(
            ledger.kpi.personalShareCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "Unsettled",
          value: formatMinorUnits(
            ledger.kpi.unsettledTotalCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "Pending Items",
          value: String(ledger.kpi.pendingItemsCount),
        },
        {
          label: "Matching Expenses",
          value: String(totalFilteredItems),
        },
      ],
      activeFilterSummary: expensesFilterSummary,
    }),
    [
      ctrl.cycleClosed,
      cycle,
      expensesFilterSummary,
      ledger.kpi.displayCurrency,
      ledger.kpi.pendingItemsCount,
      ledger.kpi.personalShareCents,
      ledger.kpi.totalGroupExpensesCents,
      ledger.kpi.unsettledTotalCents,
      normalizedActiveGroupId,
      snapshotGroupName,
      snapshotGroupStatus,
      snapshotUserRole,
      totalFilteredItems,
    ],
  );
  usePublishPageSnapshot(expensesSnapshot);

  const cycleLabel = formatCycleLabel(cycle);
  const cycleShortLabel = formatCycleLabel(cycle, "short");
  const prevCycleShort = formatCycleLabel(
    stepCycleSlugSafe(cycle, -1),
    "short",
  ).split(" ")[0];
  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    selectedCategory !== "all" ||
    ownershipFilter !== "all" ||
    statusFilter !== "all";
  const activeGroupName = activeGroup ? activeGroup.name : "All active groups";
  const effectiveError = loadError ?? ledger.syncError;
  const handleRetry = () => {
    ledger.refreshLedger();
    ctrl.router.refresh();
  };

  const sharedViewProps = {
    isLoading: ledger.isLoading,
    kpi: ledger.kpi,
    cycleShortLabel,
    cycleLabel,
    activeGroupName,
    loadError: effectiveError,
    paginatedExpenses,
    initialGroups: ledger.mergedGroups,
    balances: ledger.balances,
    currentUserId,
    selectedCategory,
    ownershipFilter,
    statusFilter,
    sortBy,
    searchQuery,
    hasActiveFilters,
    highlightedExpenseId: ledger.highlightedExpenseId,
    currentPage: safePage,
    totalPages,
    totalFilteredItems,
    pageSize: PAGE_SIZE,
    settleableDebts: ctrl.settleableDebts,
    onCategoryChange: (cat: string) => syncQueryParams({ cat, page: 1 }),
    onOwnershipChange: (next: string) =>
      syncQueryParams({ ownership: parseOwnershipParam(next), page: 1 }),
    onStatusChange: (next: string) =>
      syncQueryParams({ status: parseStatusParam(next), page: 1 }),
    onSortChange: (next: string) =>
      syncQueryParams({ sort: parseSortParam(next), page: 1 }),
    onClearSearch: () => syncQueryParams({ q: "", page: 1 }),
    onResetFilters: () =>
      syncQueryParams({
        q: "",
        cat: "all",
        ownership: "all",
        status: "all",
        sort: "date-desc",
        page: 1,
      }),
    onRetry: handleRetry,
    onPageChange: (page: number) => syncQueryParams({ page }),
    onExportCsv: () => {
      void ctrl.handleExportCsv();
    },
    onOpenAddExpense: openAddExpense,
    onInspectExpense: ctrl.setInspectExpense,
    onEditExpense: ctrl.setEditingExpense,
    onAdjustExpense: ctrl.setAdjustingExpense,
    onSettleDebtKey: (debtKey: string) => {
      ctrl.setSettleInitialDebtKey(debtKey);
      ctrl.setSettleModalOpen(true);
    },
    onRequestDeleteExpense: (exp: ExpenseResource) => {
      ctrl.setDeleteExpenseError(null);
      ctrl.setDeletingExpense(exp);
    },
  };

  return (
    <div
      id="expenses-page"
      data-testid="expenses-page"
      className="flex flex-col gap-6 pb-10"
      aria-busy={ledger.isLoading}
    >
      {effectiveError && (
        <AlertBanner
          id="expenses-load-error-banner"
          aria-label="Unable to load complete ledger"
          tone="error"
          title="Unable to load complete ledger"
          description={effectiveError}
          action={
            <Button
              id="expenses-load-error-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Retry"
              onClick={handleRetry}
            >
              Retry
            </Button>
          }
        />
      )}

      {ctrl.isFormerMemberInActiveGroup && ctrl.activeLedgerGroup && (
        <AlertBanner
          id="expenses-former-member-banner"
          tone="warning"
          title="Former Member Access"
          description={`You are a former member of ${ctrl.activeLedgerGroup.name}. You are excluded from logging or splitting new expenses, but you can still record settlements for remaining balances.`}
        />
      )}

      {!isDesktop ? (
        <ExpensesMobileList
          {...sharedViewProps}
          cycleScopedExpenses={ledger.expenses}
        />
      ) : (
        <ExpensesDesktopView
          {...sharedViewProps}
          prevCycleShort={prevCycleShort}
          activeLedgerGroup={ctrl.activeLedgerGroup}
          cycleClosed={ctrl.cycleClosed}
          expenses={ledger.expenses}
          onRequestCloseCycle={() => {
            ctrl.setCloseCycleError(null);
            ctrl.setCloseCycleConfirmOpen(true);
          }}
          onSettleNow={() => {
            ctrl.setSettleInitialDebtKey(null);
            ctrl.setSettleModalOpen(true);
          }}
        />
      )}

      <ExpensesClientModals
        currentUserId={currentUserId}
        activeGroupId={activeGroupId}
        cycle={cycle}
        cycleLabel={cycleLabel}
        shellUser={shellUser}
        modalGroups={ctrl.modalGroups}
        initialGroups={ledger.mergedGroups}
        activeLedgerGroup={ctrl.activeLedgerGroup}
        adminGroupIds={ctrl.adminGroupIds}
        settleableDebts={ctrl.settleableDebts}
        inspectExpense={ctrl.inspectExpense}
        inspectIsSettled={
          ctrl.inspectExpense
            ? isGroupSettledForUser(
                ctrl.inspectExpense.groupId,
                currentUserId,
                ledger.balances,
                ctrl.settleableDebts,
              )
            : false
        }
        onCloseInspect={() => ctrl.setInspectExpense(null)}
        editingExpense={ctrl.editingExpense}
        onCloseEdit={() => ctrl.setEditingExpense(null)}
        onEditExpense={ctrl.setEditingExpense}
        adjustingExpense={ctrl.adjustingExpense}
        onCloseAdjust={() => ctrl.setAdjustingExpense(null)}
        onAdjustExpense={ctrl.setAdjustingExpense}
        settleModalOpen={ctrl.settleModalOpen}
        settleInitialDebtKey={ctrl.settleInitialDebtKey}
        onCloseSettle={() => {
          ctrl.setSettleModalOpen(false);
          ctrl.setSettleInitialDebtKey(null);
        }}
        onSettled={ctrl.handleSettled}
        closeCycleConfirmOpen={ctrl.closeCycleConfirmOpen}
        closingCycle={ctrl.closingCycle}
        closeCycleError={ctrl.closeCycleError}
        onCloseCycleConfirm={() => {
          ctrl.setCloseCycleError(null);
          ctrl.setCloseCycleConfirmOpen(false);
        }}
        onConfirmCloseCycle={ctrl.handleConfirmCloseCycle}
        deletingExpense={ctrl.deletingExpense}
        isDeletingExpense={ctrl.isDeletingExpense}
        deleteExpenseError={ctrl.deleteExpenseError}
        onRequestDeleteExpense={(exp) => {
          ctrl.setDeleteExpenseError(null);
          ctrl.setDeletingExpense(exp);
        }}
        onCloseDelete={() => {
          ctrl.setDeleteExpenseError(null);
          ctrl.setDeletingExpense(null);
        }}
        onConfirmDelete={ctrl.handleConfirmSoftDelete}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onExpenseUpdated={ctrl.handleExpenseUpdated}
        onAdjustmentCreated={ctrl.handleAdjustmentCreated}
        toasts={ctrl.toasts}
        onDismissToast={ctrl.dismissToast}
      />
    </div>
  );
}
