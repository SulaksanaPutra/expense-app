"use client";

import * as React from "react";
import { Paperclip, Pencil, RefreshCw, Trash2 } from "lucide-react";
import {
  AlertBanner,
  Badge,
  Button,
  ConfirmDialog,
  Dialog,
} from "@/components/ui";
import type {
  ExpenseGroupInfo,
  ExpenseLedgerRecord,
} from "@/services/expenses/ledger";
import { formatMinorUnits } from "@/utils/money";
import { formatShortDate } from "./ExpensesTable";

export interface ExpensesDetailAndDeleteModalsProps {
  inspectExpense: ExpenseLedgerRecord | null;
  onCloseInspect: () => void;
  initialGroups: ExpenseGroupInfo[];
  currentUserId: string;
  onEditExpense?: (exp: ExpenseLedgerRecord) => void;
  onRequestDeleteExpense?: (exp: ExpenseLedgerRecord) => void;
  onAdjustExpense: (exp: ExpenseLedgerRecord) => void;
  closeCycleConfirmOpen: boolean;
  closingCycle: boolean;
  closeCycleError: string | null;
  cycleLabel: string;
  activeLedgerGroup: ExpenseGroupInfo | null;
  onCloseCycleConfirm: () => void;
  onConfirmCloseCycle: () => void;
  deletingExpense: ExpenseLedgerRecord | null;
  isDeletingExpense: boolean;
  deleteExpenseError: string | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
}

export function ExpensesDetailAndDeleteModals({
  inspectExpense,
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
  const inspectGroup = inspectExpense
    ? initialGroups.find((g) => g.id === inspectExpense.groupId)
    : null;
  const inspectMember = inspectGroup?.members.find(
    (m) => m.userId === currentUserId,
  );
  const inspectIsActiveMember = inspectMember?.status === "ACTIVE";
  const inspectIsAdmin =
    inspectIsActiveMember && inspectGroup?.currentUserRole === "ADMIN";
  const inspectIsCreator =
    inspectIsActiveMember && inspectExpense?.createdBy === currentUserId;
  const inspectIsArchived = inspectGroup?.status === "ARCHIVED";
  const canModifyInspect =
    Boolean(inspectExpense) &&
    !inspectExpense?.isLocked &&
    !inspectIsArchived &&
    (inspectIsAdmin || inspectIsCreator);

  return (
    <>
      {/* Split Inspection Dialog */}
      <Dialog
        open={inspectExpense !== null}
        onClose={onCloseInspect}
        title={inspectExpense?.description ?? "Expense Details"}
        description={
          inspectExpense
            ? `${inspectExpense.groupName} · ${formatShortDate(inspectExpense.expenseDate)}`
            : undefined
        }
        size="md"
        footer={
          <div className="flex flex-wrap items-center gap-2">
            {canModifyInspect && inspectExpense && (
              <>
                {onEditExpense && (
                  <Button
                    id="expenses-inspect-edit-expense-btn"
                    type="button"
                    variant="secondary"
                    size="sm"
                    leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => {
                      const target = inspectExpense;
                      onCloseInspect();
                      onEditExpense(target);
                    }}
                  >
                    Edit Expense
                  </Button>
                )}
                {onRequestDeleteExpense && (
                  <Button
                    id="expenses-inspect-delete-expense-btn"
                    type="button"
                    variant="danger-soft"
                    size="sm"
                    leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
                    onClick={() => {
                      const target = inspectExpense;
                      onCloseInspect();
                      onRequestDeleteExpense(target);
                    }}
                  >
                    Delete Expense
                  </Button>
                )}
              </>
            )}
            {inspectExpense?.isLocked &&
              inspectGroup &&
              !inspectIsArchived &&
              inspectIsActiveMember && (
                <Button
                  id="expenses-inspect-log-adjustment-btn"
                  type="button"
                  variant="primary"
                  size="sm"
                  leftIcon={
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={() => {
                    const target = inspectExpense;
                    onCloseInspect();
                    onAdjustExpense(target);
                  }}
                >
                  Log Adjustment
                </Button>
              )}
            <Button
              id="expenses-inspect-close-btn"
              type="button"
              variant="secondary"
              size="sm"
              onClick={onCloseInspect}
            >
              Close
            </Button>
          </div>
        }
      >
        {inspectExpense && (
          <div className="flex flex-col gap-4">
            {inspectExpense.isLocked && (
              <AlertBanner
                tone="warning"
                title="Immutable Locked Expense"
                description={
                  inspectExpense.isCycleClosed
                    ? "This expense belongs to a closed billing cycle and cannot be edited or deleted. Log an Offsetting Adjustment if a correction is needed."
                    : "A pairwise settlement watermark covers this expense, locking its split breakdown against edits."
                }
              />
            )}

            <div className="grid grid-cols-2 gap-3 rounded-panel border border-hairline bg-surface-container-low p-4 text-body-sm">
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                  Total Amount
                </span>
                <span className="font-semibold tabular-nums text-ink">
                  {formatMinorUnits(
                    inspectExpense.amountCents,
                    inspectExpense.currency,
                  )}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                  Paid By
                </span>
                <span className="font-semibold text-ink">
                  {inspectExpense.paidBy === currentUserId
                    ? `You (${inspectExpense.payerName})`
                    : inspectExpense.payerName}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                  Category
                </span>
                <span className="font-medium text-ink">
                  {inspectExpense.category}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                  Status
                </span>
                <Badge
                  tone={
                    inspectExpense.isLocked
                      ? "neutral"
                      : inspectExpense.isSettledForUser
                        ? "success"
                        : "warning"
                  }
                  size="sm"
                >
                  {inspectExpense.isLocked
                    ? "Locked"
                    : inspectExpense.isSettledForUser
                      ? "Settled"
                      : "Pending"}
                </Badge>
              </div>
            </div>

            {inspectExpense.receiptUrl && (
              <a
                id="expenses-inspect-receipt-link"
                href={`/api/receipts?path=${encodeURIComponent(inspectExpense.receiptUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-fit items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View attached receipt</span>
              </a>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
                Point-in-Time Split Snapshot ({inspectExpense.splitMethod})
              </span>
              <ul className="divide-y divide-divider-soft rounded-panel border border-hairline bg-canvas">
                {inspectExpense.splitBreakdown.map((item) => {
                  const member = inspectGroup?.members.find(
                    (m) => m.userId === item.user_id,
                  );
                  const memberName = member?.name ?? "Group Member";
                  return (
                    <li
                      key={item.user_id}
                      className="flex items-center justify-between px-4 py-2.5 text-body-sm"
                    >
                      <span className="font-medium text-ink">
                        {item.user_id === currentUserId
                          ? `${memberName} (You)`
                          : memberName}
                      </span>
                      <span className="font-semibold tabular-nums text-ink">
                        {formatMinorUnits(
                          item.share_cents,
                          inspectExpense.currency,
                        )}
                        {item.percentage !== undefined && (
                          <span className="ml-1.5 text-xs font-normal text-outline">
                            ({item.percentage}%)
                          </span>
                        )}
                        {item.shares !== undefined && (
                          <span className="ml-1.5 text-xs font-normal text-outline">
                            ({item.shares} sh)
                          </span>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </Dialog>

      {/* Close & Lock Billing Cycle Confirmation */}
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

      {/* Soft-Delete Confirmation Dialog */}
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
