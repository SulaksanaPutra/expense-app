"use client";

import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useOptionalToast, type ToastItemProps } from "@/components/ui/toast";
import type { ExpenseResource } from "@/dto/expenses";
import type { ListExpenseReportsResponse } from "@/dto/expense-reports";
import type { SettlementResource } from "@/dto/settlements";
import { invalidateGroupDomain } from "@/utils/query-keys";
import { downloadExpensesReport } from "@/utils/export";
import {
  extractApiErrorMessage,
  fetchJsonOrEmptyList,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";

function createSpinTimerStore() {
  let spinning = false;
  let timerId: number | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timerId !== null) {
          window.clearTimeout(timerId);
          timerId = null;
          spinning = false;
        }
      };
    },
    getSnapshot: () => spinning,
    getServerSnapshot: () => false,
    trigger: () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      spinning = true;
      notify();
      timerId = window.setTimeout(() => {
        timerId = null;
        spinning = false;
        notify();
      }, 500);
    },
  };
}

export function useDashboardActions({
  activeGroup,
  activeGroupId,
  groups = [],
  cycle,
  refreshSummary,
  setAddedExpenses,
  setEditedExpenses,
  setDeletedExpenseIds,
  setAddedSettlements,
}: {
  activeGroup: ReturnType<typeof composeShellState>["groups"][number] | null;
  activeGroupId: string;
  groups?: ReadonlyArray<{ id: string; name: string }>;
  cycle: string;
  refreshSummary: () => void;
  setAddedExpenses: React.Dispatch<React.SetStateAction<ExpenseResource[]>>;
  setEditedExpenses: React.Dispatch<
    React.SetStateAction<Record<string, ExpenseResource>>
  >;
  setDeletedExpenseIds: React.Dispatch<React.SetStateAction<string[]>>;
  setAddedSettlements: React.Dispatch<
    React.SetStateAction<SettlementResource[]>
  >;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [toasts, setToasts] = React.useState<ToastItemProps[]>([]);
  const [deletingExpense, setDeletingExpense] =
    React.useState<ExpenseResource | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = React.useState(false);
  const [deleteExpenseError, setDeleteExpenseError] = React.useState<
    string | null
  >(null);
  const [isRefreshing, startRefreshTransition] = React.useTransition();
  const [spinStore] = React.useState(createSpinTimerStore);
  const isSpinning = React.useSyncExternalStore(
    spinStore.subscribe,
    spinStore.getSnapshot,
    spinStore.getServerSnapshot,
  );

  const invalidateMutationScope = React.useCallback(
    (groupId?: string) => {
      const targetGroupId =
        groupId ??
        (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE
          ? activeGroupId
          : undefined);
      void invalidateGroupDomain(queryClient, {
        groupId: targetGroupId,
        cycle,
        scope: "metrics",
      });
    },
    [activeGroupId, cycle, queryClient],
  );

  const groupNameById = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const group of groups) {
      map.set(group.id, group.name);
    }
    if (activeGroup) {
      map.set(activeGroup.id, activeGroup.name);
    }
    return map;
  }, [activeGroup, groups]);

  const toastContext = useOptionalToast();

  const pushToast = React.useCallback(
    (toast: Omit<ToastItemProps, "id">) => {
      if (toastContext) {
        toastContext.pushToast(toast);
        return;
      }
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { ...toast, id }]);
    },
    [toastContext],
  );

  const dismissToast = React.useCallback(
    (id: string) => {
      if (toastContext) {
        toastContext.dismissToast(id);
        return;
      }
      setToasts((prev) => prev.filter((t) => t.id !== id));
    },
    [toastContext],
  );

  const handleRefresh = React.useCallback(() => {
    spinStore.trigger();
    refreshSummary();
    startRefreshTransition(() => {
      router.refresh();
    });
  }, [refreshSummary, router, spinStore]);

  const handleExportCsv = React.useCallback(async () => {
    const scopeLabel = activeGroup?.slug ?? "all-groups";
    const qs = new URLSearchParams({ cycleSlug: cycle });
    if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
      qs.set("groupId", activeGroupId);
    }
    try {
      const payload = await fetchJsonOrEmptyList<ListExpenseReportsResponse>(
        `/api/expenses/report?${qs.toString()}`,
      );
      if (payload.data.length === 0) {
        pushToast({
          tone: "info",
          title: "Nothing to export",
          description: "No matching expenses found for this period.",
        });
        return;
      }

      downloadExpensesReport({
        scopeLabel,
        cycleSlug: payload.meta?.cycleSlug || cycle,
        format: "csv",
        expenses: payload.data.map((report) => ({
          id: report.expenseId,
          groupName:
            groupNameById.get(report.groupId) ?? activeGroup?.name ?? "Group",
          expenseDate: report.expenseDate,
          description: report.description,
          category: report.category,
          payer: { fullName: report.payer.fullName },
          amountCents: report.amountCents,
          currency: report.currency,
          splitMethod: report.splitMethod,
          isLocked: report.isLocked,
        })),
      });
      pushToast({
        tone: "success",
        title: "CSV export started",
        description: `Downloading ${activeGroup ? activeGroup.name : "All Groups"} transactions for ${formatCycleLabel(cycle)}.`,
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Export failed",
        description:
          err instanceof Error && err.message
            ? err.message
            : "Network error while exporting expense report.",
      });
    }
  }, [activeGroup, activeGroupId, cycle, groupNameById, pushToast]);

  const handleExpenseUpdated = React.useCallback(
    (payload: {
      expense: ExpenseResource;
      revisionId?: string | null;
      notificationCount?: number;
    }) => {
      const updated = payload.expense;
      setEditedExpenses((prev) => ({ ...prev, [updated.id]: updated }));
      pushToast({
        tone: "success",
        title: "Expense updated",
        description: `${updated.description} (${formatMinorUnits(updated.amountCents, updated.currency)}) saved.`,
      });
      invalidateMutationScope(updated.groupId);
      refreshSummary();
    },
    [invalidateMutationScope, pushToast, refreshSummary, setEditedExpenses],
  );

  const handleAdjustmentCreated = React.useCallback(
    (created: ExpenseResource) => {
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === created.id) ? prev : [created, ...prev],
      );
      const groupName =
        groupNameById.get(created.groupId) ?? activeGroup?.name ?? "Group";
      pushToast({
        tone: "success",
        title: "Offsetting adjustment logged",
        description: `${created.description} (${formatMinorUnits(created.amountCents, created.currency)}) added to ${groupName}.`,
      });
      invalidateMutationScope(created.groupId);
      refreshSummary();
    },
    [
      activeGroup,
      groupNameById,
      invalidateMutationScope,
      pushToast,
      refreshSummary,
      setAddedExpenses,
    ],
  );

  const handleSettled = React.useCallback(
    (settlement: SettlementResource) => {
      const status = settlement.status ?? "CONFIRMED";
      setAddedSettlements((prev) => [settlement, ...prev]);
      const rail = settlement.paymentRail ?? "OTHER";
      const amt = formatMinorUnits(settlement.amountCents, settlement.currency);
      pushToast({
        tone: status === "PENDING_CONFIRMATION" ? "info" : "success",
        title:
          status === "PENDING_CONFIRMATION"
            ? "Payment marked as paid"
            : "Settlement recorded",
        description:
          status === "PENDING_CONFIRMATION"
            ? `Sent ${amt} via ${rail} for recipient confirmation.`
            : `Logged ${amt} via ${rail}.`,
      });
      invalidateMutationScope(settlement.groupId);
      refreshSummary();
    },
    [invalidateMutationScope, pushToast, refreshSummary, setAddedSettlements],
  );

  const handleConfirmSoftDelete = React.useCallback(async () => {
    if (!deletingExpense || isDeletingExpense) return;
    setDeleteExpenseError(null);
    setIsDeletingExpense(true);

    try {
      const res = await fetchResponse(
        `/api/expenses/${encodeURIComponent(deletingExpense.id)}?groupId=${encodeURIComponent(deletingExpense.groupId)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupId: deletingExpense.groupId }),
        },
      );
      const data = await parseJsonSafe<{
        data?: unknown;
        error?: string;
      } | null>(res, null);

      if (!res.ok) {
        setDeleteExpenseError(
          extractApiErrorMessage(
            data,
            "Unable to delete expense. Please try again.",
          ),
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
      invalidateMutationScope(deletedTarget.groupId);
      refreshSummary();
      pushToast({
        tone: "success",
        title: "Expense deleted",
        description: `${deletedTarget.description} removed from active balances and ledger.`,
      });
    } catch (err) {
      setDeleteExpenseError(
        err instanceof Error && err.message
          ? err.message
          : "Network error while deleting expense.",
      );
      setIsDeletingExpense(false);
    }
  }, [
    deletingExpense,
    invalidateMutationScope,
    isDeletingExpense,
    pushToast,
    refreshSummary,
    setDeletedExpenseIds,
  ]);

  return {
    toasts,
    pushToast,
    dismissToast,
    deletingExpense,
    setDeletingExpense,
    isDeletingExpense,
    deleteExpenseError,
    setDeleteExpenseError,
    isRefreshing,
    isSpinning,
    handleRefresh,
    handleExportCsv,
    handleExpenseUpdated,
    handleAdjustmentCreated,
    handleSettled,
    handleConfirmSoftDelete,
  };
}
