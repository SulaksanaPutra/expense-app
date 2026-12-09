"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ToastItem } from "@/components/ui/Toast";
import type { ShellGroupSummary } from "@/components/shell/types";
import type { ExpenseResource } from "@/dto/expenses";
import type {
  ExpenseReportResource,
  ListExpenseReportsResponse,
} from "@/dto/expense-reports";
import type { SettlementResource } from "@/dto/settlements";
import {
  sanitizeExportFilenameSegment,
  serializeCsv,
  triggerBlobDownload,
} from "@/utils/export";
import { formatMinorUnits, formatMinorUnitsDecimal } from "@/utils/money";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";

export interface UseDashboardActionsParams {
  activeGroup: ShellGroupSummary | null;
  activeGroupId: string;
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
}

function downloadExpenseReportCsv(params: {
  scopeLabel: string;
  cycleSlug: string;
  reports: readonly ExpenseReportResource[];
}): void {
  const headers = [
    "ID",
    "Group",
    "Date",
    "Description",
    "Category",
    "Paid By",
    "Amount",
    "Currency",
    "Split Method",
    "Locked",
  ];
  const rows = params.reports.map((report) => [
    report.expenseId,
    report.groupName,
    report.expenseDate.slice(0, 10),
    report.description,
    report.category,
    report.payer.fullName,
    formatMinorUnitsDecimal(report.amountCents, report.currency),
    report.currency,
    report.splitMethod,
    report.isLocked ? "Yes" : "No",
  ]);
  const safeScope = sanitizeExportFilenameSegment(params.scopeLabel);
  const safeCycle = sanitizeExportFilenameSegment(params.cycleSlug);
  const filename = `ledgersplit-${safeScope}-${safeCycle}.csv`;
  const csv = serializeCsv(headers, rows);
  triggerBlobDownload(csv, filename, "text/csv;charset=utf-8");
}

export function useDashboardActions({
  activeGroup,
  activeGroupId,
  cycle,
  refreshSummary,
  setAddedExpenses,
  setEditedExpenses,
  setDeletedExpenseIds,
  setAddedSettlements,
}: UseDashboardActionsParams) {
  const router = useRouter();
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const [deletingExpense, setDeletingExpense] =
    React.useState<ExpenseResource | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = React.useState(false);
  const [deleteExpenseError, setDeleteExpenseError] = React.useState<
    string | null
  >(null);
  const [isRefreshing, startRefreshTransition] = React.useTransition();
  const [isSpinning, setIsSpinning] = React.useState(false);
  const spinTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
      }
    };
  }, []);

  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const handleRefresh = React.useCallback(() => {
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
    }
    setIsSpinning(true);
    spinTimerRef.current = window.setTimeout(() => {
      setIsSpinning(false);
      spinTimerRef.current = null;
    }, 500);
    refreshSummary();
    startRefreshTransition(() => {
      router.refresh();
    });
  }, [refreshSummary, router]);

  const handleExportCsv = React.useCallback(async () => {
    const scopeLabel = activeGroup?.slug ?? "all-groups";
    const qs = new URLSearchParams({ cycleSlug: cycle });
    if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
      qs.set("groupId", activeGroupId);
    }
    try {
      const response = await fetch(`/api/expenses/report?${qs.toString()}`);
      const payload = (await response.json()) as
        | (Partial<ListExpenseReportsResponse> & { error?: string })
        | null;
      if (!response.ok || !Array.isArray(payload?.data)) {
        pushToast({
          tone: "error",
          title: "Export failed",
          description: payload?.error || "Unable to download expense report.",
        });
        return;
      }

      downloadExpenseReportCsv({
        scopeLabel,
        cycleSlug: payload.meta?.cycleSlug || cycle,
        reports: payload.data,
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
  }, [activeGroup, activeGroupId, cycle, pushToast]);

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
      refreshSummary();
      router.refresh();
    },
    [pushToast, refreshSummary, router, setEditedExpenses],
  );

  const handleAdjustmentCreated = React.useCallback(
    (created: ExpenseResource) => {
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === created.id) ? prev : [created, ...prev],
      );
      pushToast({
        tone: "success",
        title: "Offsetting adjustment logged",
        description: `${created.description} (${formatMinorUnits(created.amountCents, created.currency)}) added to ${created.groupName}.`,
      });
      refreshSummary();
      router.refresh();
    },
    [pushToast, refreshSummary, router, setAddedExpenses],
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
      refreshSummary();
      router.refresh();
    },
    [pushToast, refreshSummary, router, setAddedSettlements],
  );

  const handleConfirmSoftDelete = React.useCallback(async () => {
    if (!deletingExpense || isDeletingExpense) return;
    setDeleteExpenseError(null);
    setIsDeletingExpense(true);

    try {
      const res = await fetch(
        `/api/expenses/${encodeURIComponent(deletingExpense.id)}?groupId=${encodeURIComponent(deletingExpense.groupId)}`,
        {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupId: deletingExpense.groupId }),
        },
      );
      const data = (await res.json()) as {
        data?: unknown;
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
      refreshSummary();
      pushToast({
        tone: "success",
        title: "Expense deleted",
        description: `${deletedTarget.description} removed from active balances and ledger.`,
      });
      router.refresh();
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
    isDeletingExpense,
    pushToast,
    refreshSummary,
    router,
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
