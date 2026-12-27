"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { Paperclip, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, useRetainedModalValue } from "@/components/ui/dialog";
import type { ExpenseResource } from "@/dto/expenses";
import { formatShortDate } from "@/utils/date";
import { formatMinorUnits } from "@/utils/money";

export interface DashboardExpenseDetailModalProps {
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
  currentUserId: string;
  onEditExpense: (exp: ExpenseResource) => void;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  deletingExpense: ExpenseResource | null;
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
  const retainedInspectExpense = useRetainedModalValue(inspectExpense);
  const retainedDeletingExpense = useRetainedModalValue(deletingExpense);

  const inspectGroup = retainedInspectExpense
    ? effectiveGroups.find((g) => g.id === retainedInspectExpense.groupId)
    : null;
  const deletingGroupName = retainedDeletingExpense
    ? (effectiveGroups.find((g) => g.id === retainedDeletingExpense.groupId)
        ?.name ?? "Group")
    : "Group";
  const inspectMember = inspectGroup?.members.find(
    (m) => m.userId === currentUserId,
  );
  const inspectIsActiveMember = inspectMember?.status === "ACTIVE";
  const inspectIsAdmin =
    inspectIsActiveMember && inspectGroup?.currentUserRole === "ADMIN";
  const inspectIsCreator =
    inspectIsActiveMember &&
    retainedInspectExpense?.createdBy === currentUserId;
  const inspectIsArchived = inspectGroup?.status === "ARCHIVED";
  const canModifyInspect =
    Boolean(retainedInspectExpense) &&
    !retainedInspectExpense?.isLocked &&
    !inspectIsArchived &&
    (inspectIsAdmin || inspectIsCreator);

  return (
    <>
      <Dialog
        id="dashboard-expense-detail-dialog"
        open={inspectExpense !== null}
        onClose={onCloseInspect}
        title={retainedInspectExpense?.description ?? "Expense Details"}
        aria-label={retainedInspectExpense?.description ?? "Expense Details"}
        description={
          retainedInspectExpense
            ? `${inspectGroup?.name ?? "Group"} · ${formatShortDate(retainedInspectExpense.expenseDate)}`
            : undefined
        }
        size="md"
        footer={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end">
            {canModifyInspect && retainedInspectExpense && (
              <>
                <Button
                  id="dashboard-inspect-edit-expense-btn"
                  type="button"
                  variant="secondary"
                  size="sm"
                  leftIcon={
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={() => {
                    if (!inspectExpense) return;
                    const target = inspectExpense;
                    onCloseInspect();
                    onEditExpense(target);
                  }}
                  className="h-11 w-full sm:h-9 sm:w-auto"
                >
                  Edit Expense
                </Button>
                <Button
                  id="dashboard-inspect-delete-expense-btn"
                  type="button"
                  variant="danger-soft"
                  size="sm"
                  leftIcon={
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  }
                  onClick={() => {
                    if (!inspectExpense) return;
                    const target = inspectExpense;
                    onCloseInspect();
                    onRequestDeleteExpense(target);
                  }}
                  className="h-11 w-full sm:h-9 sm:w-auto"
                >
                  Delete Expense
                </Button>
              </>
            )}
            {retainedInspectExpense?.isLocked &&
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
                    if (!inspectExpense) return;
                    const target = inspectExpense;
                    onCloseInspect();
                    onAdjustExpense(target);
                  }}
                  className="h-11 w-full sm:h-9 sm:w-auto"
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
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              Close
            </Button>
          </div>
        }
      >
        {retainedInspectExpense && (
          <div className="flex flex-col gap-4">
            {retainedInspectExpense.isLocked && (
              <AlertBanner
                tone="warning"
                title="Immutable Locked Expense"
                description="This expense is locked by a closed billing cycle or settlement watermark and cannot be edited or deleted. Log an Offsetting Adjustment if a correction is needed."
              />
            )}

            <div className="grid grid-cols-2 gap-3 rounded-panel border border-hairline bg-canvas-parchment p-4 text-body-sm">
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Total Amount
                </span>
                <span className="font-semibold tabular-nums text-ink">
                  {formatMinorUnits(
                    retainedInspectExpense.amountCents,
                    retainedInspectExpense.currency,
                  )}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Paid By
                </span>
                <span className="font-semibold text-ink">
                  {retainedInspectExpense.paidBy === currentUserId
                    ? `You (${retainedInspectExpense.payer.fullName})`
                    : retainedInspectExpense.payer.fullName}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Category
                </span>
                <span className="font-medium text-ink">
                  {retainedInspectExpense.category}
                </span>
              </div>
              <div>
                <span className="block text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Status
                </span>
                <Badge
                  tone={retainedInspectExpense.isLocked ? "success" : "warning"}
                  size="sm"
                >
                  {retainedInspectExpense.isLocked ? "Settled" : "Pending"}
                </Badge>
              </div>
            </div>

            {retainedInspectExpense.receiptUrl && (
              <a
                id="dashboard-inspect-receipt-link"
                aria-label="View attached receipt"
                href={`/api/receipts?path=${encodeURIComponent(retainedInspectExpense.receiptUrl)}&format=redirect`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-11 w-fit items-center gap-1.5 text-xs font-medium text-primary hover:underline"
              >
                <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
                <span>View attached receipt</span>
              </a>
            )}

            <div className="flex flex-col gap-2">
              <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                Point-in-Time Split Snapshot (
                {retainedInspectExpense.splitMethod})
              </span>
              <ul className="divide-y divide-divider-soft rounded-panel border border-hairline bg-canvas">
                {retainedInspectExpense.splitBreakdown.map((item) => {
                  const member = inspectGroup?.members.find(
                    (m) => m.userId === item.userId,
                  );
                  const memberFullName = member?.fullName ?? "Group Member";
                  return (
                    <li
                      key={item.userId}
                      className="flex items-center justify-between px-4 py-2.5 text-body-sm"
                    >
                      <span className="font-medium text-ink">
                        {item.userId === currentUserId
                          ? `${memberFullName} (You)`
                          : memberFullName}
                      </span>
                      <span className="font-semibold tabular-nums text-ink">
                        {formatMinorUnits(
                          item.shareCents,
                          retainedInspectExpense.currency,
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

      <ConfirmDialog
        id="dashboard-delete-expense-confirm-dialog"
        open={deletingExpense !== null}
        onClose={() => {
          if (!isDeletingExpense) {
            onCloseDelete();
          }
        }}
        onConfirm={onConfirmDelete}
        title="Delete Unlocked Expense?"
        description={
          retainedDeletingExpense
            ? `Soft-delete "${retainedDeletingExpense.description}" (${formatMinorUnits(retainedDeletingExpense.amountCents, retainedDeletingExpense.currency)}) from ${deletingGroupName}? Active group balances will recalculate immediately.`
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
