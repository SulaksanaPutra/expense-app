"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { AddEditExpenseModal } from "@/components/shared/add-edit-expense-modal";
import { RecordSettlementModal } from "@/components/shared/record-settlement-modal";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ShellUserResource } from "@/dto/shell";
import { ToastContainer } from "@/components/ui/toast";
import type { ToastItemProps } from "@/components/ui/toast";
import type { ExpenseAdjustmentResource } from "@/dto/expense-adjustments";
import type { ExpenseResource } from "@/dto/expenses";
import type { SettlementResource } from "@/dto/settlements";
import { ExpensesDetailAndDeleteModals } from "@/app/(app)/expenses/components/expenses-detail-and-delete-modals";

export interface ExpensesClientModalsProps {
  currentUserId: string;
  activeGroupId: string;
  cycle: string;
  cycleLabel: string;
  shellUser:
    | (NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      })
    | null;
  modalGroups: (ReturnType<typeof composeShellState>["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[];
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
  activeLedgerGroup: {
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
  } | null;
  adminGroupIds: string[];
  settleableDebts: (GroupDebtResource & { groupName?: string })[];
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
  toasts: ToastItemProps[];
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
  const modalUser: ShellUserResource = shellUser ?? {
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
