"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { AddEditExpenseModal } from "@/components/shared/add-edit-expense-modal";
import { RecordSettlementModal } from "@/components/shared/record-settlement-modal";
import type { ShellUserResource } from "@/dto/shell";
import { ToastContainer, type ToastItemProps } from "@/components/ui/toast";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import { DashboardExpenseDetailModal } from "@/app/(app)/dashboard/components/dashboard-expense-detail-modal";

export interface DashboardModalsProps {
  settlementModalOpen: boolean;
  onCloseSettlementModal: () => void;
  settleableDebts: GroupDebtResource[];
  currentUserId: string;
  adminGroupIds: string[];
  selectedDebtKey: string | null;
  shellUser:
    | (NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      })
    | null;
  onSettled: (settlement: SettlementResource) => void;
  inspectExpense: ExpenseResource | null;
  onCloseInspect: () => void;
  effectiveGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  }[];
  editingExpense: ExpenseResource | null;
  onCloseEditing: () => void;
  onEditExpense: (exp: ExpenseResource) => void;
  adjustingExpense: ExpenseResource | null;
  onCloseAdjusting: () => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  deletingExpense: ExpenseResource | null;
  isDeletingExpense: boolean;
  deleteExpenseError: string | null;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
  modalGroups: (ReturnType<typeof composeShellState>["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[];
  activeGroupId: string;
  cycle: string;
  onReceiptStorageUsedBytesChange: (bytes: number) => void;
  onExpenseUpdated: (payload: {
    expense: ExpenseResource;
    revisionId?: string | null;
    notificationCount?: number;
  }) => void;
  onAdjustmentCreated: (created: ExpenseResource) => void;
  toasts: ToastItemProps[];
  onDismissToast: (id: string) => void;
}

export function DashboardModals({
  settlementModalOpen,
  onCloseSettlementModal,
  settleableDebts,
  currentUserId,
  adminGroupIds,
  selectedDebtKey,
  shellUser,
  onSettled,
  inspectExpense,
  onCloseInspect,
  effectiveGroups,
  editingExpense,
  onCloseEditing,
  onEditExpense,
  adjustingExpense,
  onCloseAdjusting,
  onAdjustExpense,
  deletingExpense,
  isDeletingExpense,
  deleteExpenseError,
  onRequestDeleteExpense,
  onCloseDelete,
  onConfirmDelete,
  modalGroups,
  activeGroupId,
  cycle,
  onReceiptStorageUsedBytesChange,
  onExpenseUpdated,
  onAdjustmentCreated,
  toasts,
  onDismissToast,
}: DashboardModalsProps) {
  const fallbackUser: ShellUserResource = shellUser ?? {
    id: currentUserId,
    fullName: "Member",
    email: "",
  };

  return (
    <>
      <RecordSettlementModal
        open={settlementModalOpen}
        onClose={onCloseSettlementModal}
        debts={settleableDebts}
        currentUserId={currentUserId}
        adminGroupIds={adminGroupIds}
        initialDebtKey={selectedDebtKey}
        defaultPaymentRail={shellUser?.defaultPaymentRail}
        onSettled={onSettled}
      />

      <DashboardExpenseDetailModal
        inspectExpense={inspectExpense}
        onCloseInspect={onCloseInspect}
        effectiveGroups={effectiveGroups}
        currentUserId={currentUserId}
        onEditExpense={onEditExpense}
        onRequestDeleteExpense={onRequestDeleteExpense}
        onAdjustExpense={onAdjustExpense}
        deletingExpense={deletingExpense}
        isDeletingExpense={isDeletingExpense}
        deleteExpenseError={deleteExpenseError}
        onCloseDelete={onCloseDelete}
        onConfirmDelete={onConfirmDelete}
      />

      <AddEditExpenseModal
        open={editingExpense !== null}
        onClose={onCloseEditing}
        mode="edit"
        expense={editingExpense}
        onSwitchToAdjustment={() => {
          const target = editingExpense;
          onCloseEditing();
          if (target) onAdjustExpense(target);
        }}
        groups={modalGroups}
        activeGroupId={editingExpense?.groupId ?? activeGroupId}
        currentUser={fallbackUser}
        cycle={cycle}
        onReceiptStorageUsedBytesChange={onReceiptStorageUsedBytesChange}
        onUpdated={onExpenseUpdated}
      />

      <AddEditExpenseModal
        open={adjustingExpense !== null}
        onClose={onCloseAdjusting}
        mode="adjustment"
        expense={adjustingExpense}
        groups={modalGroups}
        activeGroupId={adjustingExpense?.groupId ?? activeGroupId}
        currentUser={fallbackUser}
        cycle={cycle}
        onReceiptStorageUsedBytesChange={onReceiptStorageUsedBytesChange}
        onCreated={onAdjustmentCreated}
      />

      <ToastContainer toasts={toasts} onDismiss={onDismissToast} />
    </>
  );
}
