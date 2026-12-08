"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, Lock } from "lucide-react";
import {
  AlertBanner,
  Button,
  Card,
  Pagination,
  ToastContainer,
} from "@/components/ui";
import type { ToastItem } from "@/components/ui";
import { useActiveGroup, useIsDesktop } from "@/components/shell";
import type { ShellGroupSummary } from "@/components/shell/types";
import {
  ALL_GROUPS_VALUE,
  formatCycleLabel,
} from "@/utils/url-state";
import type { PaginationMeta } from "@/dto/common";
import type {
  BillingCycleResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  SettlementResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import {
  expenseResourceToLedgerRecord,
  isBillingCycleClosedForWindow,
  stepCycleSlugSafe,
  type ExpenseBillingCycleRecord,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
} from "@/utils/expense-ledger";
import { formatMinorUnits } from "@/utils/money";
import { AddEditExpenseModal, RecordSettlementModal } from "@/components/shared";
import { ExpensesDetailAndDeleteModals } from "./ExpensesDetailAndDeleteModals";
import { ExpensesFilterBar } from "./ExpensesFilterBar";
import { ExpensesKpiRow } from "./ExpensesKpiRow";
import { ExpensesMobileList } from "./ExpensesMobileList";
import { ExpensesTable } from "./ExpensesTable";
import {
  parseOwnershipParam,
  parseSortParam,
  parseStatusParam,
  useExpensesFilters,
  useExpensesLedgerState,
} from "./useExpensesLedger";

const PAGE_SIZE = 8;

export interface ExpensesClientProps {
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  initialGroups: ExpenseGroupInfo[];
  initialExpenses: Array<ExpenseLedgerRecord | ExpenseResource>;
  initialSettlements: ExpenseSettlementRecord[];
  initialBillingCycles: ExpenseBillingCycleRecord[];
  initialSummary?: ExpensesKpiSummaryResource;
  initialSimplifiedDebts?: SimplifiedDebtResource[];
  initialPagination?: PaginationMeta;
  loadError?: string | null;
}

export function ExpensesClient({
  currentUserId,
  userBaseCurrency,
  personalShareCapCents: _personalShareCapCents,
  initialGroups,
  initialExpenses,
  initialSettlements,
  initialBillingCycles,
  initialSummary,
  initialSimplifiedDebts,
  initialPagination,
  loadError = null,
}: ExpensesClientProps) {
  const router = useRouter();
  const isDesktop = useIsDesktop();
  const {
    groups: shellGroups,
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
    shellUser?.baseCurrency ?? userBaseCurrency;

  const {
    expenses,
    billingCycles,
    kpi,
    simplifiedDebts,
    pagination,
    highlightedExpenseId,
    triggerExpenseHighlight,
    refreshLedger,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
    setAddedSettlements,
    setAddedBillingCycles,
  } = useExpensesLedgerState({
    initialGroups,
    shellGroups,
    initialExpenses,
    initialSettlements,
    initialBillingCycles,
    initialSummary,
    initialSimplifiedDebts,
    initialPagination,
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

  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const toastCounter = React.useRef(0);
  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
    toastCounter.current += 1;
    setToasts((prev) => [
      ...prev,
      { ...toast, id: `exp-toast-${toastCounter.current}` },
    ]);
  }, []);
  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const [settleModalOpen, setSettleModalOpen] = React.useState(false);
  const [settleInitialDebtKey, setSettleInitialDebtKey] = React.useState<
    string | null
  >(null);
  const [inspectExpense, setInspectExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [editingExpense, setEditingExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [adjustingExpense, setAdjustingExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [closeCycleConfirmOpen, setCloseCycleConfirmOpen] =
    React.useState(false);
  const [closingCycle, setClosingCycle] = React.useState(false);
  const [closeCycleError, setCloseCycleError] = React.useState<string | null>(
    null,
  );
  const [deletingExpense, setDeletingExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = React.useState(false);
  const [deleteExpenseError, setDeleteExpenseError] = React.useState<
    string | null
  >(null);

  const modalGroups = React.useMemo<ShellGroupSummary[]>(() => {
    const shellById = new Map(shellGroups.map((g) => [g.id, g]));
    return initialGroups.map((g) => {
      const existing = shellById.get(g.id);
      if (existing) return existing;
      return {
        id: g.id,
        name: g.name,
        slug: g.slug,
        status: g.status,
        groupType: "RESIDENTIAL",
        baseCurrency: g.baseCurrency,
        defaultSplitMode: g.defaultSplitMode,
        activeSplitCount: 0,
        members: g.members
          .filter((m) => m.status === "ACTIVE")
          .map((m) => ({
            id: m.userId,
            name: m.name,
          })),
      };
    });
  }, [initialGroups, shellGroups]);

  const handleExpenseUpdated = React.useCallback(
    (payload: {
      expense: ExpenseResource;
      revisionId?: string | null;
      notificationCount?: number;
    }) => {
      const updated = payload.expense;
      const nextRecord = expenseResourceToLedgerRecord(updated);

      setEditedExpenses((prev) => ({ ...prev, [updated.id]: nextRecord }));
      triggerExpenseHighlight(updated.id);
      const notifCount = payload.notificationCount ?? 0;
      pushToast({
        tone: "success",
        title: "Expense updated",
        description:
          notifCount > 0
            ? `${updated.description} (${formatMinorUnits(updated.amountCents, updated.currency)}) saved. Recorded revision and notified ${notifCount} ${notifCount === 1 ? "member" : "members"}.`
            : `${updated.description} (${formatMinorUnits(updated.amountCents, updated.currency)}) saved with revision history.`,
      });
      refreshLedger();
      router.refresh();
    },
    [
      pushToast,
      refreshLedger,
      router,
      setEditedExpenses,
      triggerExpenseHighlight,
    ],
  );

  const handleAdjustmentCreated = React.useCallback(
    (created: ExpenseResource) => {
      const newRecord = expenseResourceToLedgerRecord(created);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id) ? prev : [newRecord, ...prev],
      );
      triggerExpenseHighlight(newRecord.id);
      pushToast({
        tone: "success",
        title: "Offsetting adjustment logged",
        description: `${created.description} (${formatMinorUnits(created.amountCents, created.currency)}) added to ${newRecord.groupName}.`,
      });
      refreshLedger();
      router.refresh();
    },
    [pushToast, refreshLedger, router, setAddedExpenses, triggerExpenseHighlight],
  );

  const handleConfirmSoftDelete = React.useCallback(async () => {
    if (!deletingExpense || isDeletingExpense) return;
    setDeleteExpenseError(null);
    setIsDeletingExpense(true);

    try {
      const res = await fetch(
        `/api/groups/${encodeURIComponent(deletingExpense.groupId)}/expenses/${encodeURIComponent(deletingExpense.id)}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok) {
        setDeleteExpenseError(
          data?.error || "Unable to delete expense. Please try again.",
        );
        setIsDeletingExpense(false);
        return;
      }

      const deletedTarget = deletingExpense;
      setDeletedExpenseIds((prev) =>
        prev.includes(deletedTarget.id) ? prev : [...prev, deletedTarget.id],
      );
      setDeletingExpense(null);
      setIsDeletingExpense(false);
      refreshLedger();
      pushToast({
        tone: "success",
        title: "Expense deleted",
        description: `${deletedTarget.description} removed from active balances and ledger.`,
      });
      router.refresh();
    } catch {
      setDeleteExpenseError("Network error while deleting expense.");
      setIsDeletingExpense(false);
    }
  }, [
    deletingExpense,
    isDeletingExpense,
    pushToast,
    router,
    setDeletedExpenseIds,
  ]);

  const handleOwnershipChange = (nextOwnership: string) => {
    syncQueryParams({
      ownership: parseOwnershipParam(nextOwnership),
      page: 1,
    });
  };

  const handleStatusChange = (nextStatus: string) => {
    syncQueryParams({
      status: parseStatusParam(nextStatus),
      page: 1,
    });
  };

  const handleCategoryChange = (cat: string) => {
    syncQueryParams({ cat, page: 1 });
  };

  const handleSortChange = (nextSort: string) => {
    syncQueryParams({ sort: parseSortParam(nextSort), page: 1 });
  };

  const handlePageChange = (page: number) => {
    syncQueryParams({ page });
  };

  const handleResetFilters = () => {
    syncQueryParams({
      q: "",
      cat: "all",
      ownership: "all",
      status: "all",
      sort: "date-desc",
      page: 1,
    });
  };

  const shellInstantTag = shellUser?.instantSettlementTag;

  const effectiveGroups = React.useMemo<ExpenseGroupInfo[]>(() => {
    const shellById = new Map(shellGroups.map((sg) => [sg.id, sg]));
    return initialGroups.map((g) => {
      const sg = shellById.get(g.id);
      const nextMembers =
        shellInstantTag !== undefined
          ? g.members.map((m) =>
              m.userId === currentUserId
                ? {
                    ...m,
                    instantSettlementTag: shellInstantTag ?? null,
                  }
                : m,
            )
          : g.members;
      if (!sg) {
        return nextMembers === g.members ? g : { ...g, members: nextMembers };
      }
      return {
        ...g,
        defaultSplitMode: sg.defaultSplitMode ?? g.defaultSplitMode,
        simplifyDebts: sg.simplifyDebts ?? g.simplifyDebts,
        members: nextMembers,
      };
    });
  }, [currentUserId, initialGroups, shellGroups, shellInstantTag]);

  const scopedGroups = React.useMemo(
    () =>
      activeGroupId === ALL_GROUPS_VALUE
        ? effectiveGroups
        : effectiveGroups.filter((g) => g.id === activeGroupId),
    [activeGroupId, effectiveGroups],
  );

  const adminGroupIds = React.useMemo(
    () =>
      scopedGroups
        .filter((group) => {
          const member = group.members.find((m) => m.userId === currentUserId);
          const userStatus = group.currentUserStatus ?? member?.status ?? null;
          return userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
        })
        .map((group) => group.id),
    [currentUserId, scopedGroups],
  );

  const settleableDebts = React.useMemo(() => {
    const scopedGroupById = new Map(scopedGroups.map((g) => [g.id, g]));
    const allowedEdges = simplifiedDebts.filter((edge) => {
      const group = scopedGroupById.get(edge.groupId);
      if (!group || group.status === "ARCHIVED") return false;
      const member = group.members.find((m) => m.userId === currentUserId);
      const userStatus = group.currentUserStatus ?? member?.status ?? null;
      const isActiveAdmin =
        userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
      return (
        isActiveAdmin ||
        edge.payerId === currentUserId ||
        edge.recipientId === currentUserId
      );
    });

    return [...allowedEdges].sort((a, b) => {
      const rank = (edge: (typeof allowedEdges)[number]) =>
        edge.payerId === currentUserId
          ? 0
          : edge.recipientId === currentUserId
            ? 1
            : 2;
      return rank(a) - rank(b) || b.amountCents - a.amountCents;
    });
  }, [currentUserId, scopedGroups, simplifiedDebts]);

  const activeLedgerGroup = React.useMemo(
    () =>
      activeGroupId === ALL_GROUPS_VALUE
        ? null
        : (effectiveGroups.find((g) => g.id === activeGroupId) ?? null),
    [activeGroupId, effectiveGroups],
  );

  const isFormerMemberInActiveGroup = React.useMemo(() => {
    if (!activeLedgerGroup) return false;
    const status =
      activeLedgerGroup.currentUserStatus ??
      activeLedgerGroup.members.find((m) => m.userId === currentUserId)?.status;
    return status === "FORMER_MEMBER";
  }, [activeLedgerGroup, currentUserId]);

  const isCycleClosed = React.useMemo(
    () =>
      scopedGroups.length > 0 &&
      scopedGroups.every((g) =>
        isBillingCycleClosedForWindow(
          g.id,
          cycle,
          g.billingCycleAnchorDay,
          billingCycles,
        ),
      ),
    [billingCycles, cycle, scopedGroups],
  );

  const handleConfirmCloseCycle = React.useCallback(async () => {
    if (!activeLedgerGroup || closingCycle) return;
    setCloseCycleError(null);
    setClosingCycle(true);
    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(activeLedgerGroup.id)}/billing-cycles/close`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cycle }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        data?: {
          billingCycle?: BillingCycleResource;
          lockedExpenseCount?: number;
        };
        error?: string;
      };
      if (!response.ok || !payload.data?.billingCycle) {
        setCloseCycleError(
          payload.error || "Unable to close and lock this billing cycle.",
        );
        setClosingCycle(false);
        return;
      }

      const closed = payload.data.billingCycle;
      setAddedBillingCycles((prev) => [
        ...prev,
        {
          id: closed.id,
          groupId: closed.groupId,
          periodStart: closed.periodStart,
          periodEnd: closed.periodEnd,
          status: closed.status,
        },
      ]);
      const lockedCount = payload.data.lockedExpenseCount ?? 0;
      refreshLedger();
      const label = formatCycleLabel(cycle);
      pushToast({
        tone: "success",
        title: "Billing cycle closed & locked",
        description: `${label} for ${activeLedgerGroup.name} is now CLOSED (${lockedCount} ${lockedCount === 1 ? "expense" : "expenses"} locked).`,
      });
      setCloseCycleConfirmOpen(false);
      setClosingCycle(false);
      router.refresh();
    } catch {
      setCloseCycleError("Network error while closing billing cycle.");
      setClosingCycle(false);
    }
  }, [activeLedgerGroup, closingCycle, cycle, pushToast, refreshLedger, router, setAddedBillingCycles]);

  const totalFilteredItems = pagination?.totalItems ?? expenses.length;
  const totalPages =
    pagination?.totalPages ??
    Math.max(1, Math.ceil(totalFilteredItems / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedExpenses = React.useMemo(() => {
    if (pagination) return expenses;
    const start = (safePage - 1) * PAGE_SIZE;
    return expenses.slice(start, start + PAGE_SIZE);
  }, [expenses, pagination, safePage]);

  const handleExportCsv = () => {
    const scopeParam = activeGroupId || ALL_GROUPS_VALUE;
    const params = new URLSearchParams({
      group: scopeParam,
      cycle,
      format: "csv",
    });
    if (selectedCategory && selectedCategory !== "all") {
      params.set("cat", selectedCategory);
    }
    if (ownershipFilter !== "all") {
      params.set("ownership", ownershipFilter);
    }
    if (statusFilter !== "all") {
      params.set("status", statusFilter);
    }
    if (searchQuery.trim()) {
      params.set("q", searchQuery.trim());
    }
    if (sortBy !== "date-desc") {
      params.set("sort", sortBy);
    }
    const url = `/api/expenses/export?${params.toString()}`;
    const link = document.createElement("a");
    link.href = url;
    const scopeLabel = activeGroup?.slug ?? "all-groups";
    link.download = `ledgersplit-${scopeLabel}-${cycle}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    pushToast({
      tone: "success",
      title: "CSV export started",
      description: `Downloading ${activeGroup ? activeGroup.name : "All Groups"} transactions for ${formatCycleLabel(cycle)}.`,
    });
  };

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

  const cycleScopedExpenses = expenses;

  return (
    <div className="flex flex-col gap-6 pb-10">
      {loadError && (
        <AlertBanner
          tone="error"
          title="Unable to load complete ledger"
          description={loadError}
          action={
            <Button
              id="expenses-load-error-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => router.refresh()}
            >
              Retry
            </Button>
          }
        />
      )}

      {isFormerMemberInActiveGroup && activeLedgerGroup && (
        <AlertBanner
          tone="warning"
          title="Former Member Access"
          description={`You are a former member of ${activeLedgerGroup.name}. You are excluded from logging or splitting new expenses, but you can still record settlements for remaining balances.`}
        />
      )}

      {/* Mobile Expenses Ledger Layout (< lg) */}
      {!isDesktop ? (
      <ExpensesMobileList
        kpi={kpi}
        cycleShortLabel={cycleShortLabel}
        cycleLabel={cycleLabel}
        activeGroupName={activeGroup ? activeGroup.name : "All active groups"}
        loadError={loadError}
        cycleScopedExpenses={cycleScopedExpenses}
        paginatedExpenses={paginatedExpenses}
        initialGroups={initialGroups}
        currentUserId={currentUserId}
        selectedCategory={selectedCategory}
        ownershipFilter={ownershipFilter}
        statusFilter={statusFilter}
        sortBy={sortBy}
        searchQuery={searchQuery}
        hasActiveFilters={hasActiveFilters}
        highlightedExpenseId={highlightedExpenseId}
        currentPage={safePage}
        totalPages={totalPages}
        totalFilteredItems={totalFilteredItems}
        pageSize={PAGE_SIZE}
        settleableDebts={settleableDebts}
        onCategoryChange={handleCategoryChange}
        onOwnershipChange={handleOwnershipChange}
        onStatusChange={handleStatusChange}
        onSortChange={handleSortChange}
        onClearSearch={() => syncQueryParams({ q: "", page: 1 })}
        onResetFilters={handleResetFilters}
        onRetry={() => router.refresh()}
        onPageChange={handlePageChange}
        onExportCsv={handleExportCsv}
        onOpenAddExpense={openAddExpense}
        onInspectExpense={setInspectExpense}
        onEditExpense={setEditingExpense}
        onRequestDeleteExpense={(exp) => {
          setDeleteExpenseError(null);
          setDeletingExpense(exp);
        }}
        onAdjustExpense={setAdjustingExpense}
        onSettleDebtKey={(debtKey) => {
          setSettleInitialDebtKey(debtKey);
          setSettleModalOpen(true);
        }}
      />

      ) : (
      /* Desktop Expenses Ledger Layout (>= lg) */
      <div className="flex flex-col gap-6">
        {/* Page Header */}
        <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              Expenses Ledger
            </h1>
            <p className="mt-0.5 text-sm text-outline tabular-nums">
              {kpi.transactionCount} shared{" "}
              {kpi.transactionCount === 1 ? "expense" : "expenses"} ·{" "}
              {activeGroup ? activeGroup.name : "All active groups"} · {cycleLabel}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
            {activeLedgerGroup &&
              activeLedgerGroup.currentUserRole === "ADMIN" &&
              activeLedgerGroup.status !== "ARCHIVED" &&
              !isCycleClosed && (
                <Button
                  id="expenses-close-lock-cycle-btn"
                  type="button"
                  variant="secondary"
                  size="md"
                  leftIcon={<Lock className="h-4 w-4 text-outline" aria-hidden="true" />}
                  onClick={() => {
                    setCloseCycleError(null);
                    setCloseCycleConfirmOpen(true);
                  }}
                >
                  Close &amp; Lock Cycle
                </Button>
              )}
            <Button
              id="expenses-export-csv-btn"
              type="button"
              variant="secondary"
              size="md"
              leftIcon={
                <Download className="h-4 w-4 text-outline" aria-hidden="true" />
              }
              onClick={handleExportCsv}
            >
              Export CSV
            </Button>
          </div>
        </section>

        {/* 3-Column KPI Summary Row */}
        <ExpensesKpiRow
          kpi={kpi}
          filteredCount={totalFilteredItems}
          cycleShortLabel={cycleShortLabel}
          prevCycleShort={prevCycleShort}
          hasSettleableDebts={settleableDebts.length > 0}
          onSettleNow={() => {
            setSettleInitialDebtKey(null);
            setSettleModalOpen(true);
          }}
        />

        {/* Filter Toolbar + Ledger Table */}
        <div className="motion-page-reveal motion-stagger-1 flex flex-col gap-6">
          <ExpensesFilterBar
            transactionCount={kpi.transactionCount}
            filteredCount={totalFilteredItems}
            cycleScopedExpenses={cycleScopedExpenses}
            selectedCategory={selectedCategory}
            ownershipFilter={ownershipFilter}
            statusFilter={statusFilter}
            sortBy={sortBy}
            searchQuery={searchQuery}
            onCategoryChange={handleCategoryChange}
            onOwnershipChange={handleOwnershipChange}
            onStatusChange={handleStatusChange}
            onSortChange={handleSortChange}
            onClearSearch={() => syncQueryParams({ q: "", page: 1 })}
            onResetFilters={handleResetFilters}
          />

          {/* 8-Column Expenses Ledger Table + Pagination */}
          <Card
            variant="section"
            padding="none"
            data-tour="expenses-table"
            className="overflow-hidden tabular-nums"
          >
            <ExpensesTable
              paginatedExpenses={paginatedExpenses}
              initialGroups={initialGroups}
              currentUserId={currentUserId}
              sortBy={sortBy}
              hasActiveFilters={hasActiveFilters}
              cycleLabel={cycleLabel}
              activeGroupName={activeGroup ? activeGroup.name : "All active groups"}
              loadError={loadError}
              highlightedExpenseId={highlightedExpenseId}
              settleableDebts={settleableDebts}
              onSortChange={handleSortChange}
              onResetFilters={handleResetFilters}
              onRetry={() => router.refresh()}
              onOpenAddExpense={openAddExpense}
              onInspectExpense={setInspectExpense}
              onEditExpense={setEditingExpense}
              onAdjustExpense={setAdjustingExpense}
              onSettleDebtKey={(debtKey) => {
                setSettleInitialDebtKey(debtKey);
                setSettleModalOpen(true);
              }}
              onRequestDeleteExpense={(exp) => {
                setDeleteExpenseError(null);
                setDeletingExpense(exp);
              }}
            />

            <div className="border-t border-hairline bg-canvas px-4 py-3.5 md:px-6">
              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                totalItems={totalFilteredItems}
                pageSize={PAGE_SIZE}
                itemLabel="itemized expenses"
                onPageChange={handlePageChange}
                className="pt-0"
              />
            </div>
          </Card>
        </div>
      </div>
      )}

      <ExpensesDetailAndDeleteModals
        inspectExpense={inspectExpense}
        onCloseInspect={() => setInspectExpense(null)}
        initialGroups={initialGroups}
        currentUserId={currentUserId}
        onEditExpense={setEditingExpense}
        onRequestDeleteExpense={(exp) => {
          setDeleteExpenseError(null);
          setDeletingExpense(exp);
        }}
        onAdjustExpense={setAdjustingExpense}
        closeCycleConfirmOpen={closeCycleConfirmOpen}
        closingCycle={closingCycle}
        closeCycleError={closeCycleError}
        cycleLabel={cycleLabel}
        activeLedgerGroup={activeLedgerGroup}
        onCloseCycleConfirm={() => {
          setCloseCycleError(null);
          setCloseCycleConfirmOpen(false);
        }}
        onConfirmCloseCycle={handleConfirmCloseCycle}
        deletingExpense={deletingExpense}
        isDeletingExpense={isDeletingExpense}
        deleteExpenseError={deleteExpenseError}
        onCloseDelete={() => {
          setDeleteExpenseError(null);
          setDeletingExpense(null);
        }}
        onConfirmDelete={handleConfirmSoftDelete}
      />

      {/* Record Settlement Modal */}
      <RecordSettlementModal
        open={settleModalOpen}
        onClose={() => {
          setSettleModalOpen(false);
          setSettleInitialDebtKey(null);
        }}
        debts={settleableDebts}
        currentUserId={currentUserId}
        adminGroupIds={adminGroupIds}
        initialDebtKey={settleInitialDebtKey}
        defaultPaymentRail={shellUser?.defaultPaymentRail}
        currentUserInstantTag={shellUser?.instantSettlementTag}
        onSettled={(created: SettlementResource) => {
          setAddedSettlements((prev) => [
            {
              id: created.id,
              groupId: created.groupId,
              payerId: created.payerId,
              recipientId: created.recipientId,
              amountCents: created.amountCents,
              currency: created.currency,
              settledAt: created.settledAt,
              status: created.status,
            },
            ...prev,
          ]);
          const railLabel = created.paymentRail ?? "OTHER";
          pushToast({
            tone: "success",
            title: created.status === "PENDING_CONFIRMATION" ? "Payment marked pending confirmation" : "Settlement recorded",
            description: `Logged ${formatMinorUnits(created.amountCents, created.currency)} via ${railLabel}.`,
          });
          refreshLedger();
          router.refresh();
        }}
      />

      {/* Edit Expense Modal */}
      <AddEditExpenseModal
        open={editingExpense !== null}
        onClose={() => setEditingExpense(null)}
        mode="edit"
        expense={editingExpense}
        onSwitchToAdjustment={() => {
          const target = editingExpense;
          setEditingExpense(null);
          if (target) setAdjustingExpense(target);
        }}
        groups={modalGroups}
        activeGroupId={editingExpense?.groupId ?? activeGroupId}
        currentUser={
          shellUser ?? {
            id: currentUserId,
            fullName: "Member",
            email: "",
          }
        }
        cycle={cycle}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onUpdated={handleExpenseUpdated}
      />

      {/* Offsetting Adjustment Modal */}
      <AddEditExpenseModal
        open={adjustingExpense !== null}
        onClose={() => setAdjustingExpense(null)}
        mode="adjustment"
        expense={adjustingExpense}
        groups={modalGroups}
        activeGroupId={adjustingExpense?.groupId ?? activeGroupId}
        currentUser={
          shellUser ?? {
            id: currentUserId,
            fullName: "Member",
            email: "",
          }
        }
        cycle={cycle}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onCreated={handleAdjustmentCreated}
      />

      {toasts.length > 0 && (
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      )}
    </div>
  );
}
