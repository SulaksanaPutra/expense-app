"use client";

import * as React from "react";
import { AlertBanner } from "@/components/ui/AlertBanner";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import type { ExpenseResource } from "@/dto/expenses";
import { formatMinorUnits } from "@/utils/money";
import { ExpenseInspectModal } from "./expense-inspect-modal";
import type { LedgerGroupSummary } from "../utils/expenses-rollup";

export interface ExpensesDetailAndDeleteModalsProps {
  inspectExpense: ExpenseResource | null;
  inspectIsSettled: boolean;
  onCloseInspect: () => void;
  initialGroups: LedgerGroupSummary[];
  currentUserId: string;
  onEditExpense?: (exp: ExpenseResource) => void;
  onRequestDeleteExpense?: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  closeCycleConfirmOpen: boolean;
  closingCycle: boolean;
  closeCycleError: string | null;
  cycleLabel: string;
  activeLedgerGroup: LedgerGroupSummary | null;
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
          deletingExpense
            ? `Delete "${deletingExpense.description}" (${formatMinorUnits(deletingExpense.amountCents, deletingExpense.currency)}) from ${deletingExpense.groupName}? It will be removed from active group balances and ledger lists.`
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
