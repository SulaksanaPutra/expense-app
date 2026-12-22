"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import type { ShellUserResource } from "@/dto/shell";
import { useOptionalToast, type ToastItemProps } from "@/components/ui/toast";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import type { ExpenseResource } from "@/dto/expenses";
import type { ListExpensesRequest } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import { invalidateGroupDomain } from "@/utils/query-keys";
import { formatMinorUnits } from "@/utils/money";
import { formatCycleLabel } from "@/utils/url-state";
import {
  closeBillingCycleApi,
  deleteExpenseApi,
  exportExpensesReportCsv,
} from "@/app/(app)/expenses/utils/expenses-actions";
import {
  buildModalGroups,
  deriveExpensesGroupScope,
} from "@/app/(app)/expenses/utils/expenses-group-scope";

export function useExpensesClientController(params: {
  currentUserId: string;
  activeGroupId: string;
  activeGroup:
    | (ReturnType<typeof composeShellState>["groups"][number] & {
        members?: Array<{
          id: string;
          fullName: string;
          avatarUrl?: string | null;
        }>;
      })
    | null;
  cycle: string;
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
  shellGroups: (ReturnType<typeof composeShellState>["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[];
  archivedGroupIds?: readonly string[];
  debts: GroupDebtResource[];
  billingCycles: BillingCycleResource[];
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  searchQuery: string;
  refreshLedger: () => void;
  triggerExpenseHighlight: (id: string) => void;
  setEditedExpenses: React.Dispatch<
    React.SetStateAction<Record<string, ExpenseResource>>
  >;
  setDeletedExpenseIds: React.Dispatch<React.SetStateAction<string[]>>;
  setAddedSettlements: React.Dispatch<
    React.SetStateAction<SettlementResource[]>
  >;
  setAddedBillingCycles: React.Dispatch<
    React.SetStateAction<BillingCycleResource[]>
  >;
  shellUser: ShellUserResource | null;
}) {
  const {
    currentUserId,
    activeGroupId,
    activeGroup,
    cycle,
    initialGroups,
    shellGroups,
    archivedGroupIds,
    debts,
    billingCycles,
    selectedCategory,
    ownershipFilter,
    searchQuery,
    refreshLedger,
    triggerExpenseHighlight,
    setEditedExpenses,
    setDeletedExpenseIds,
    setAddedSettlements,
    setAddedBillingCycles,
  } = params;

  const router = useRouter();
  const queryClient = useQueryClient();
  const toastContext = useOptionalToast();
  const [toasts, setToasts] = React.useState<ToastItemProps[]>([]);
  const toastCounter = React.useRef(0);
  const pushToast = React.useCallback(
    (toast: Omit<ToastItemProps, "id">) => {
      if (toastContext) {
        toastContext.pushToast(toast);
        return;
      }
      toastCounter.current += 1;
      setToasts((prev) => [
        ...prev,
        { ...toast, id: `exp-toast-${toastCounter.current}` },
      ]);
    },
    [toastContext],
  );
  const dismissToast = React.useCallback(
    (id: string) => {
      if (toastContext) {
        toastContext.dismissToast(id);
        return;
      }
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [toastContext],
  );

  const [settleModalOpen, setSettleModalOpen] = React.useState(false);
  const [settleInitialDebtKey, setSettleInitialDebtKey] = React.useState<
    string | null
  >(null);
  const [inspectExpense, setInspectExpense] =
    React.useState<ExpenseResource | null>(null);
  const [editingExpense, setEditingExpense] =
    React.useState<ExpenseResource | null>(null);
  const [adjustingExpense, setAdjustingExpense] =
    React.useState<ExpenseResource | null>(null);
  const [closeCycleConfirmOpen, setCloseCycleConfirmOpen] =
    React.useState(false);
  const [closingCycle, setClosingCycle] = React.useState(false);
  const [closeCycleError, setCloseCycleError] = React.useState<string | null>(
    null,
  );
  const [deletingExpense, setDeletingExpense] =
    React.useState<ExpenseResource | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = React.useState(false);
  const [deleteExpenseError, setDeleteExpenseError] = React.useState<
    string | null
  >(null);

  const modalGroups = React.useMemo(
    () => buildModalGroups(initialGroups, shellGroups),
    [initialGroups, shellGroups],
  );

  const groupScope = React.useMemo(
    () =>
      deriveExpensesGroupScope({
        initialGroups,
        shellGroups,
        archivedGroupIds,
        activeGroupId,
        currentUserId,
        cycle,
        debts,
        billingCycles,
      }),
    [
      activeGroupId,
      archivedGroupIds,
      billingCycles,
      currentUserId,
      cycle,
      debts,
      initialGroups,
      shellGroups,
    ],
  );

  const handleExpenseUpdated = React.useCallback(
    (payload: {
      expense: ExpenseResource;
      revisionId?: string | null;
      notificationCount?: number;
    }) => {
      const updated = payload.expense;
      setEditedExpenses((prev) => ({ ...prev, [updated.id]: updated }));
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
      void invalidateGroupDomain(queryClient, {
        groupId: updated.groupId,
        cycle,
        scope: "metrics",
      });
      refreshLedger();
      router.refresh();
    },
    [
      cycle,
      pushToast,
      queryClient,
      refreshLedger,
      router,
      setEditedExpenses,
      triggerExpenseHighlight,
    ],
  );

  const handleAdjustmentCreated = React.useCallback(
    (adjustment: ExpenseAdjustmentResource) => {
      triggerExpenseHighlight(adjustment.expenseId);
      const sign = adjustment.deltaCents >= 0 ? "+" : "-";
      pushToast({
        tone: "success",
        title: "Offsetting adjustment logged",
        description: `${adjustment.reason} (${sign}${formatMinorUnits(Math.abs(adjustment.deltaCents), adjustment.currency)}) recorded.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId:
          activeGroupId && activeGroupId !== "all" ? activeGroupId : undefined,
        cycle,
        scope: "metrics",
      });
      refreshLedger();
      router.refresh();
    },
    [
      activeGroupId,
      cycle,
      pushToast,
      queryClient,
      refreshLedger,
      router,
      triggerExpenseHighlight,
    ],
  );

  const handleConfirmSoftDelete = React.useCallback(async () => {
    if (!deletingExpense || isDeletingExpense) return;
    setDeleteExpenseError(null);
    setIsDeletingExpense(true);
    const result = await deleteExpenseApi(
      deletingExpense.id,
      deletingExpense.groupId,
    );
    if (!result.ok) {
      setDeleteExpenseError(result.error);
      setIsDeletingExpense(false);
      return;
    }
    const deletedTarget = deletingExpense;
    setDeletedExpenseIds((prev) =>
      prev.includes(deletedTarget.id) ? prev : [...prev, deletedTarget.id],
    );
    setDeletingExpense(null);
    setIsDeletingExpense(false);
    void invalidateGroupDomain(queryClient, {
      groupId: deletedTarget.groupId,
      cycle,
      scope: "metrics",
    });
    refreshLedger();
    pushToast({
      tone: "success",
      title: "Expense deleted",
      description: `${deletedTarget.description} removed from active balances and ledger.`,
    });
    router.refresh();
  }, [
    cycle,
    deletingExpense,
    isDeletingExpense,
    pushToast,
    queryClient,
    refreshLedger,
    router,
    setDeletedExpenseIds,
  ]);

  const handleConfirmCloseCycle = React.useCallback(async () => {
    if (!groupScope.activeLedgerGroup || closingCycle) return;
    setCloseCycleError(null);
    setClosingCycle(true);
    const result = await closeBillingCycleApi(
      groupScope.activeLedgerGroup.id,
      cycle,
      groupScope.activeLedgerGroup.billingCycleAnchorDay,
    );
    if (!result.ok) {
      setCloseCycleError(result.error);
      setClosingCycle(false);
      return;
    }
    setAddedBillingCycles((prev) => [...prev, result.billingCycle]);
    void invalidateGroupDomain(queryClient, {
      groupId: groupScope.activeLedgerGroup.id,
      cycle,
      scope: "metrics",
    });
    refreshLedger();
    pushToast({
      tone: "success",
      title: "Billing cycle closed & locked",
      description: `${formatCycleLabel(cycle)} for ${groupScope.activeLedgerGroup.name} is now CLOSED (${result.lockedExpenseCount} ${result.lockedExpenseCount === 1 ? "expense" : "expenses"} locked).`,
    });
    setCloseCycleConfirmOpen(false);
    setClosingCycle(false);
    router.refresh();
  }, [
    closingCycle,
    cycle,
    groupScope.activeLedgerGroup,
    pushToast,
    queryClient,
    refreshLedger,
    router,
    setAddedBillingCycles,
  ]);

  const handleExportCsv = React.useCallback(async () => {
    const scopeLabel = activeGroup?.slug ?? "all-groups";
    const groupNameById = new Map<string, string>();
    for (const group of shellGroups) {
      groupNameById.set(group.id, group.name);
    }
    for (const group of initialGroups) {
      groupNameById.set(group.id, group.name);
    }
    if (activeGroup) {
      groupNameById.set(activeGroup.id, activeGroup.name);
    }
    const result = await exportExpensesReportCsv({
      activeGroupId,
      scopeLabel,
      cycle,
      selectedCategory,
      ownershipFilter,
      currentUserId,
      searchQuery,
      groupNameById,
    });
    if (!result.ok) {
      pushToast({
        tone: "error",
        title: "Export failed",
        description: result.error,
      });
      return;
    }
    if (result.empty) {
      pushToast({
        tone: "info",
        title: "Nothing to export",
        description: "No matching expenses found for this period.",
      });
      return;
    }
    pushToast({
      tone: "success",
      title: "CSV export started",
      description: `Downloading ${activeGroup ? activeGroup.name : "All Groups"} transactions for ${formatCycleLabel(cycle)}.`,
    });
  }, [
    activeGroup,
    activeGroupId,
    currentUserId,
    cycle,
    initialGroups,
    ownershipFilter,
    pushToast,
    searchQuery,
    selectedCategory,
    shellGroups,
  ]);

  const handleSettled = React.useCallback(
    (created: SettlementResource) => {
      setAddedSettlements((prev) => [created, ...prev]);
      const railLabel = created.paymentRail ?? "OTHER";
      pushToast({
        tone: "success",
        title:
          created.status === "PENDING_CONFIRMATION"
            ? "Payment marked pending confirmation"
            : "Settlement recorded",
        description: `Logged ${formatMinorUnits(created.amountCents, created.currency)} via ${railLabel}.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: created.groupId,
        cycle,
        scope: "metrics",
      });
      refreshLedger();
      router.refresh();
    },
    [cycle, pushToast, queryClient, refreshLedger, router, setAddedSettlements],
  );

  return {
    router,
    toasts,
    dismissToast,
    settleModalOpen,
    setSettleModalOpen,
    settleInitialDebtKey,
    setSettleInitialDebtKey,
    inspectExpense,
    setInspectExpense,
    editingExpense,
    setEditingExpense,
    adjustingExpense,
    setAdjustingExpense,
    closeCycleConfirmOpen,
    setCloseCycleConfirmOpen,
    closingCycle,
    closeCycleError,
    setCloseCycleError,
    deletingExpense,
    setDeletingExpense,
    isDeletingExpense,
    deleteExpenseError,
    setDeleteExpenseError,
    modalGroups,
    ...groupScope,
    handleExpenseUpdated,
    handleAdjustmentCreated,
    handleConfirmSoftDelete,
    handleConfirmCloseCycle,
    handleExportCsv,
    handleSettled,
  };
}
