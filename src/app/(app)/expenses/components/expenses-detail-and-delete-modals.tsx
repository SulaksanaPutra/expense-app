"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useRetainedModalValue } from "@/components/ui/dialog";
import type { ExpenseResource } from "@/dto/expenses";
import { formatMinorUnits } from "@/utils/money";
import { ExpenseInspectModal } from "@/app/(app)/expenses/components/expense-inspect-modal";

export interface ExpensesDetailAndDeleteModalsProps {
  inspectExpense: ExpenseResource | null;
  inspectIsSettled: boolean;
  onCloseInspect: () => void;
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
  currentUserId: string;
  onEditExpense?: (exp: ExpenseResource) => void;
  onRequestDeleteExpense?: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  closeCycleConfirmOpen: boolean;
  closingCycle: boolean;
  closeCycleError: string | null;
  cycleLabel: string;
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
  onCloseCycleConfirm: () => void;
  onConfirmCloseCycle: () => void;
  deletingExpense: ExpenseResource | null;
  isDeletingExpense: boolean;
  deleteExpenseError: string | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
}

export function ExpensesDetailAndDeleteModals({
  inspectExpense,
  inspectIsSettled,
  onCloseInspect,
  initialGroups,
  currentUserId,
  onEditExpense,
  onRequestDeleteExpense,
  onAdjustExpense,
  closeCycleConfirmOpen,
  closingCycle,
  closeCycleError,
  cycleLabel,
  activeLedgerGroup,
  onCloseCycleConfirm,
  onConfirmCloseCycle,
  deletingExpense,
  isDeletingExpense,
  deleteExpenseError,
  onCloseDelete,
  onConfirmDelete,
}: ExpensesDetailAndDeleteModalsProps) {
  const retainedDeletingExpense = useRetainedModalValue(deletingExpense);
  const deletingGroupName = retainedDeletingExpense
    ? (initialGroups.find((g) => g.id === retainedDeletingExpense.groupId)
        ?.name ?? "Group")
    : "Group";

  return (
    <>
      <ExpenseInspectModal
        inspectExpense={inspectExpense}
        isSettled={inspectIsSettled}
        onCloseInspect={onCloseInspect}
        initialGroups={initialGroups}
        currentUserId={currentUserId}
        onEditExpense={onEditExpense}
        onRequestDeleteExpense={onRequestDeleteExpense}
        onAdjustExpense={onAdjustExpense}
      />

      <ConfirmDialog
        open={closeCycleConfirmOpen}
        onClose={() => {
          if (!closingCycle) {
            onCloseCycleConfirm();
          }
        }}
        onConfirm={onConfirmCloseCycle}
        title={`Close & Lock ${cycleLabel}?`}
        description={
          activeLedgerGroup
            ? `Closing ${cycleLabel} for ${activeLedgerGroup.name} permanently locks all expenses in this billing period. Future corrections will require logging an Offsetting Adjustment.`
            : undefined
        }
        confirmLabel="Close & Lock Cycle"
        variant="danger"
        loading={closingCycle}
      >
        {closeCycleError && (
          <AlertBanner
            tone="error"
            title="Could not close billing cycle"
            description={closeCycleError}
          />
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={deletingExpense !== null}
        onClose={() => {
          if (!isDeletingExpense) {
            onCloseDelete();
          }
        }}
        onConfirm={onConfirmDelete}
        title="Delete Expense"
        description={
          retainedDeletingExpense
            ? `Delete "${retainedDeletingExpense.description}" (${formatMinorUnits(retainedDeletingExpense.amountCents, retainedDeletingExpense.currency)}) from ${deletingGroupName}? It will be removed from active group balances and ledger lists.`
            : undefined
        }
        confirmLabel="Delete Expense"
        variant="danger"
        loading={isDeletingExpense}
      >
        {deleteExpenseError && (
          <AlertBanner
            tone="error"
            title="Could not delete expense"
            description={deleteExpenseError}
          />
        )}
      </ConfirmDialog>
    </>
  );
}
