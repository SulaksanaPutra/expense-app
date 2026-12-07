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

function formatShortDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export interface DashboardExpenseDetailModalProps {
  inspectExpense: ExpenseLedgerRecord | null;
  onCloseInspect: () => void;
  effectiveGroups: ExpenseGroupInfo[];
  currentUserId: string;
  onEditExpense: (exp: ExpenseLedgerRecord) => void;
  onRequestDeleteExpense: (exp: ExpenseLedgerRecord) => void;
  onAdjustExpense: (exp: ExpenseLedgerRecord) => void;
  deletingExpense: ExpenseLedgerRecord | null;
  isDeletingExpense: boolean;
  deleteExpenseError: string | null;
  onCloseDelete: () => void;
  onConfirmDelete: () => void;
}

export function DashboardExpenseDetailModal({
  inspectExpense,
  onCloseInspect,
  effectiveGroups,
  currentUserId,
  onEditExpense,
  onRequestDeleteExpense,
  onAdjustExpense,
  deletingExpense,
  isDeletingExpense,
  deleteExpenseError,
  onCloseDelete,
  onConfirmDelete,
}: DashboardExpenseDetailModalProps) {
  const inspectGroup = inspectExpense
    ? effectiveGroups.find((g) => g.id === inspectExpense.groupId)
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
                <Button
                  id="dashboard-inspect-edit-expense-btn"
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
                <Button
                  id="dashboard-inspect-delete-expense-btn"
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
              </>
            )}
            {inspectExpense?.isLocked &&
              inspectGroup &&
              !inspectIsArchived &&
              inspectIsActiveMember && (
                <Button
                  id="dashboard-inspect-log-adjustment-btn"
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
              id="dashboard-inspect-close-btn"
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

            <div className="grid grid-cols-2 gap-3 rounded-panel border border-hairline bg-canvas-parchment p-4 text-body-sm">
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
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
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Paid By
                </span>
                <span className="font-semibold text-ink">
                  {inspectExpense.paidBy === currentUserId
                    ? `You (${inspectExpense.payerName})`
                    : inspectExpense.payerName}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Category
                </span>
                <span className="font-medium text-ink">
                  {inspectExpense.category}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Status
                </span>
                <Badge
                  tone={
                    inspectExpense.isSettledForUser || inspectExpense.isLocked
                      ? "success"
                      : "warning"
                  }
                  size="sm"
                >
                  {inspectExpense.isSettledForUser || inspectExpense.isLocked
                    ? "Settled"
                    : "Pending"}
                </Badge>
              </div>
            </div>

            {inspectExpense.receiptUrl && (
              <a
                id="dashboard-inspect-receipt-link"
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
              <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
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
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
        )}
      </Dialog>

      {/* Soft-Delete Confirmation Dialog */}
      <ConfirmDialog
        open={deletingExpense !== null}
        onClose={() => {
          if (!isDeletingExpense) {
            onCloseDelete();
          }
        }}
        onConfirm={onConfirmDelete}
        title="Delete Unlocked Expense?"
        description={
          deletingExpense
            ? `Soft-delete "${deletingExpense.description}" (${formatMinorUnits(deletingExpense.amountCents, deletingExpense.currency)}) from ${deletingExpense.groupName}? Active group balances will recalculate immediately.`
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
