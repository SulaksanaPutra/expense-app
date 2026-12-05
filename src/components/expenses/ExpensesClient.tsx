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
} from "@/components/shell/url-state";
import {
  computeExpensesKpiSummary,
  computePerGroupDebtEdges,
  evaluateExpenseLockAndSettlement,
  filterAndSortExpenses,
  isBillingCycleClosedForWindow,
  stepCycleSlugSafe,
  type ExpenseBillingCycleRecord,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
} from "@/lib/expenses/ledger";
import { useDashboardFxRates } from "@/components/dashboard/useDashboardLedger";
import { formatMinorUnits } from "@/lib/money";
import type { Database } from "@/types/database";
import { AddEditExpenseModal } from "./AddEditExpenseModal";
import { ExpensesDetailAndDeleteModals } from "./ExpensesDetailAndDeleteModals";
import { ExpensesFilterBar } from "./ExpensesFilterBar";
import { ExpensesKpiRow } from "./ExpensesKpiRow";
import { ExpensesMobileList } from "./ExpensesMobileList";
import { ExpensesTable } from "./ExpensesTable";
import { RecordSettlementModal } from "./RecordSettlementModal";
import {
  mapDbExpenseToLedgerRecord,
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
  initialExpenses: ExpenseLedgerRecord[];
  initialSettlements: ExpenseSettlementRecord[];
  initialBillingCycles: ExpenseBillingCycleRecord[];
  loadError?: string | null;
}

export function ExpensesClient({
  currentUserId,
  userBaseCurrency,
  personalShareCapCents,
  initialGroups,
  initialExpenses,
  initialSettlements,
  initialBillingCycles,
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
    expenses,
    settlements,
    billingCycles,
    highlightedExpenseId,
    triggerExpenseHighlight,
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
    currentUserId,
  });

  const {
    searchQuery,
    ownershipFilter,
    statusFilter,
    selectedCategory,
    sortBy,
    currentPage,
    syncQueryParams,
  } = useExpensesFilters();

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
      expense: Database["public"]["Tables"]["expenses"]["Row"];
      revision?: Database["public"]["Tables"]["expense_revisions"]["Row"];
      notifications?: Database["public"]["Tables"]["notifications"]["Row"][];
    }) => {
      const updated = payload.expense;
      const breakdown = Array.isArray(updated.split_breakdown)
        ? updated.split_breakdown
        : [];
      const lockEval = evaluateExpenseLockAndSettlement({
        expense: {
          id: updated.id,
          groupId: updated.group_id,
          paidBy: updated.paid_by,
          expenseDate: updated.expense_date,
          isLocked: Boolean(updated.is_locked),
          splitBreakdown: breakdown,
        },
        currentUserId,
        billingCycles,
        settlements,
      });

      const nextRecord = mapDbExpenseToLedgerRecord(
        updated,
        initialGroups,
        lockEval,
      );

      setEditedExpenses((prev) => ({ ...prev, [updated.id]: nextRecord }));
      triggerExpenseHighlight(updated.id);
      const notifCount = payload.notifications?.length ?? 0;
      pushToast({
        tone: "success",
        title: "Expense updated",
        description:
          notifCount > 0
            ? `${updated.description} (${formatMinorUnits(updated.amount_cents, updated.currency)}) saved. Recorded revision and notified ${notifCount} ${notifCount === 1 ? "member" : "members"}.`
            : `${updated.description} (${formatMinorUnits(updated.amount_cents, updated.currency)}) saved with revision history.`,
      });
      router.refresh();
    },
    [
      billingCycles,
      currentUserId,
      initialGroups,
      pushToast,
      router,
      setEditedExpenses,
      settlements,
      triggerExpenseHighlight,
    ],
  );

  const handleAdjustmentCreated = React.useCallback(
    (created: Database["public"]["Tables"]["expenses"]["Row"]) => {
      const newRecord = mapDbExpenseToLedgerRecord(created, initialGroups);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id) ? prev : [newRecord, ...prev],
      );
      triggerExpenseHighlight(newRecord.id);
      pushToast({
        tone: "success",
        title: "Offsetting adjustment logged",
        description: `${created.description} (${formatMinorUnits(created.amount_cents, created.currency)}) added to ${newRecord.groupName}.`,
      });
      router.refresh();
    },
    [initialGroups, pushToast, router, setAddedExpenses, triggerExpenseHighlight],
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

  const effectivePersonalShareCapCents =
    shellUser?.personalShareCapCents !== undefined
      ? shellUser.personalShareCapCents
      : personalShareCapCents;
  const effectiveUserBaseCurrency =
    shellUser?.baseCurrency ?? userBaseCurrency;

  const activeFxRates = useDashboardFxRates(
    activeGroupId,
    effectiveUserBaseCurrency,
    effectiveGroups,
  );

  const kpi = React.useMemo(
    () =>
      computeExpensesKpiSummary({
        expenses,
        groups: effectiveGroups,
        settlements,
        activeGroupId,
        cycleSlug: cycle,
        currentUserId,
        userBaseCurrency: effectiveUserBaseCurrency,
        personalShareCapCents: effectivePersonalShareCapCents,
        fxRates: activeFxRates,
      }),
    [
      activeFxRates,
      activeGroupId,
      currentUserId,
      cycle,
      effectiveGroups,
      effectivePersonalShareCapCents,
      effectiveUserBaseCurrency,
      expenses,
      settlements,
    ],
  );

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
    const allowedEdges = scopedGroups.flatMap((group) => {
      if (group.status === "ARCHIVED") return [];
      const member = group.members.find((m) => m.userId === currentUserId);
      const userStatus = group.currentUserStatus ?? member?.status ?? null;
      const isActiveAdmin =
        userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
      const edges = computePerGroupDebtEdges({ group, expenses, settlements });
      return isActiveAdmin
        ? edges
        : edges.filter(
            (edge) =>
              edge.payerId === currentUserId ||
              edge.recipientId === currentUserId,
          );
    });

    return allowedEdges.sort((a, b) => {
      const rank = (edge: (typeof allowedEdges)[number]) =>
        edge.payerId === currentUserId
          ? 0
          : edge.recipientId === currentUserId
            ? 1
            : 2;
      return rank(a) - rank(b) || b.amountCents - a.amountCents;
    });
  }, [currentUserId, expenses, scopedGroups, settlements]);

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
        error?: string;
        billingCycle?: Database["public"]["Tables"]["billing_cycles"]["Row"];
        lockedExpenseCount?: number;
      };
      if (!response.ok || !payload.billingCycle) {
        setCloseCycleError(
          payload.error || "Unable to close and lock this billing cycle.",
        );
        setClosingCycle(false);
        return;
      }

      const closed = payload.billingCycle;
      setAddedBillingCycles((prev) => [
        ...prev,
        {
          id: closed.id,
          groupId: closed.group_id,
          periodStart: closed.period_start,
          periodEnd: closed.period_end,
          status: closed.status,
        },
      ]);
      const lockedCount = payload.lockedExpenseCount ?? 0;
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
  }, [activeLedgerGroup, closingCycle, cycle, pushToast, router, setAddedBillingCycles]);

  const filteredExpenses = React.useMemo(
    () =>
      filterAndSortExpenses({
        expenses,
        activeGroupId,
        cycleSlug: cycle,
        currentUserId,
        ownership: ownershipFilter,
        status: statusFilter,
        searchQuery,
        category: selectedCategory,
        sortBy,
      }),
    [
      activeGroupId,
      currentUserId,
      cycle,
      expenses,
      ownershipFilter,
      searchQuery,
      selectedCategory,
      sortBy,
      statusFilter,
    ],
  );

  const totalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const paginatedExpenses = React.useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredExpenses.slice(start, start + PAGE_SIZE);
  }, [filteredExpenses, safePage]);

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

  const cycleScopedExpenses = React.useMemo(
    () =>
      filterAndSortExpenses({
        expenses,
        activeGroupId,
        cycleSlug: cycle,
        currentUserId,
        ownership: "all",
        status: "all",
        searchQuery: "",
        category: "all",
        sortBy: "date-desc",
      }),
    [activeGroupId, currentUserId, cycle, expenses],
  );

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
        totalFilteredItems={filteredExpenses.length}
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
          filteredCount={filteredExpenses.length}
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
            filteredCount={filteredExpenses.length}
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
                totalItems={filteredExpenses.length}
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
        onSettled={(created) => {
          setAddedSettlements((prev) => [
            {
              id: created.id,
              groupId: created.group_id,
              payerId: created.payer_id,
              recipientId: created.recipient_id,
              amountCents: Number(created.amount_cents),
              currency: created.currency,
              settledAt: created.settled_at,
              status: created.status,
            },
            ...prev,
          ]);
          pushToast({
            tone: "success",
            title: created.status === "PENDING_CONFIRMATION" ? "Payment marked pending confirmation" : "Settlement recorded",
            description: `Logged ${formatMinorUnits(created.amount_cents, created.currency)} via ${created.payment_rail}.`,
          });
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
