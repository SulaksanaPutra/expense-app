"use client";

import * as React from "react";
import { AddEditExpenseModal } from "@/components/shared/AddEditExpenseModal";
import { RecordSettlementModal } from "@/components/shared/RecordSettlementModal";
import type { SettlementDebtItem } from "@/components/shared/record-settlement-helpers";
import type {
  ShellGroupSummary,
  ShellUserSummary,
} from "@/components/shell/types";
import { ToastContainer } from "@/components/ui/Toast";
import type { ToastItem } from "@/components/ui/Toast";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import type { ExpenseResource } from "@/dto/expenses";
import type { SettlementResource } from "@/dto/settlements";
import { ExpensesDetailAndDeleteModals } from "./expenses-detail-and-delete-modals";
import type { LedgerGroupSummary } from "../utils/expenses-rollup";

export interface ExpensesClientModalsProps {
  currentUserId: string;
  activeGroupId: string;
  cycle: string;
  cycleLabel: string;
  shellUser: ShellUserSummary | null;
  modalGroups: ShellGroupSummary[];
  initialGroups: LedgerGroupSummary[];
  activeLedgerGroup: LedgerGroupSummary | null;
  adminGroupIds: string[];
  settleableDebts: SettlementDebtItem[];
  inspectExpense: ExpenseResource | null;
  inspectIsSettled: boolean;
  onCloseInspect: () => void;
  editingExpense: ExpenseResource | null;
  onCloseEdit: () => void;
  onEditExpense: (exp: ExpenseResource) => void;
  adjustingExpense: ExpenseResource | null;
  onCloseAdjust: () => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  settleModalOpen: boolean;
  settleInitialDebtKey: string | null;
  onCloseSettle: () => void;
  onSettled: (settlement: SettlementResource) => void;
  closeCycleConfirmOpen: boolean;
  closingCycle: boolean;
  closeCycleError: string | null;
  onCloseCycleConfirm: () => void;
  onConfirmCloseCycle: () => void;
  deletingExpense: ExpenseResource | null;
  isDeletingExpense: boolean;
  deleteExpenseError: string | null;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  onReceiptStorageUsedBytesChange: (usedBytes: number) => void;
  onExpenseUpdated: (payload: {
    expense: ExpenseResource;
    revisionId?: string | null;
    notificationCount?: number;
  }) => void;
  onAdjustmentCreated: (adjustment: ExpenseAdjustmentResource) => void;
  toasts: ToastItem[];
  onDismissToast: (id: string) => void;
}

export function ExpensesClientModals({
  currentUserId,
  activeGroupId,
  cycle,
  cycleLabel,
  shellUser,
  modalGroups,
  initialGroups,
  activeLedgerGroup,
  adminGroupIds,
  settleableDebts,
  inspectExpense,
  inspectIsSettled,
  onCloseInspect,
  editingExpense,
  onCloseEdit,
  onEditExpense,
  adjustingExpense,
  onCloseAdjust,
  onAdjustExpense,
  settleModalOpen,
  settleInitialDebtKey,
  onCloseSettle,
  onSettled,
  closeCycleConfirmOpen,
  closingCycle,
  closeCycleError,
  onCloseCycleConfirm,
  onConfirmCloseCycle,
  deletingExpense,
  isDeletingExpense,
  deleteExpenseError,
  onRequestDeleteExpense,
  onCloseDelete,
  onConfirmDelete,
  onReceiptStorageUsedBytesChange,
  onExpenseUpdated,
  onAdjustmentCreated,
  toasts,
  onDismissToast,
}: ExpensesClientModalsProps) {
  const modalUser: ShellUserSummary = shellUser ?? {
    id: currentUserId,
    fullName: "Member",
    email: "",
  };

  return (
    <>
      <ExpensesDetailAndDeleteModals
        inspectExpense={inspectExpense}
        inspectIsSettled={inspectIsSettled}
        onCloseInspect={onCloseInspect}
        initialGroups={initialGroups}
        currentUserId={currentUserId}
        onEditExpense={onEditExpense}
        onRequestDeleteExpense={onRequestDeleteExpense}
        onAdjustExpense={onAdjustExpense}
        closeCycleConfirmOpen={closeCycleConfirmOpen}
        closingCycle={closingCycle}
        closeCycleError={closeCycleError}
        cycleLabel={cycleLabel}
        activeLedgerGroup={activeLedgerGroup}
        onCloseCycleConfirm={onCloseCycleConfirm}
        onConfirmCloseCycle={onConfirmCloseCycle}
        deletingExpense={deletingExpense}
        isDeletingExpense={isDeletingExpense}
        deleteExpenseError={deleteExpenseError}
        onCloseDelete={onCloseDelete}
        onConfirmDelete={onConfirmDelete}
      />

      <RecordSettlementModal
        open={settleModalOpen}
        onClose={onCloseSettle}
        debts={settleableDebts}
        currentUserId={currentUserId}
        adminGroupIds={adminGroupIds}
        initialDebtKey={settleInitialDebtKey}
        defaultPaymentRail={shellUser?.defaultPaymentRail}
        onSettled={onSettled}
      />

      <AddEditExpenseModal
        open={editingExpense !== null}
        onClose={onCloseEdit}
        mode="edit"
        expense={editingExpense}
        onSwitchToAdjustment={() => {
          const target = editingExpense;
          onCloseEdit();
          if (target) onAdjustExpense(target);
        }}
        groups={modalGroups}
        activeGroupId={editingExpense?.groupId ?? activeGroupId}
        currentUser={modalUser}
        cycle={cycle}
        onReceiptStorageUsedBytesChange={onReceiptStorageUsedBytesChange}
        onUpdated={onExpenseUpdated}
      />

      <AddEditExpenseModal
        open={adjustingExpense !== null}
        onClose={onCloseAdjust}
        mode="adjustment"
        expense={adjustingExpense}
        groups={modalGroups}
        activeGroupId={adjustingExpense?.groupId ?? activeGroupId}
        currentUser={modalUser}
        cycle={cycle}
        onReceiptStorageUsedBytesChange={onReceiptStorageUsedBytesChange}
        onAdjustmentCreated={onAdjustmentCreated}
      />

      {toasts.length > 0 && (
        <ToastContainer toasts={toasts} onDismiss={onDismissToast} />
      )}
    </>
  );
}
