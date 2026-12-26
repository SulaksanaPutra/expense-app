"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { Paperclip, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, useRetainedModalValue } from "@/components/ui/dialog";
import type { ExpenseResource } from "@/dto/expenses";
import { useExpenseInspectMeta } from "@/app/(app)/expenses/hooks/use-expense-inspect-meta";
import { formatMinorUnits } from "@/utils/money";
import { ExpenseInspectActivitySections } from "@/app/(app)/expenses/components/expense-inspect-activity-sections";
import { formatShortDate } from "@/utils/date";
import { getExpensePermissions } from "@/app/(app)/expenses/utils/expenses-rollup";

export interface ExpenseInspectModalProps {
  inspectExpense: ExpenseResource | null;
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
  isSettled: boolean;
  onEditExpense?: (exp: ExpenseResource) => void;
  onRequestDeleteExpense?: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
}

export function ExpenseInspectModal({
  inspectExpense,
  onCloseInspect,
  initialGroups,
  currentUserId,
  isSettled,
  onEditExpense,
  onRequestDeleteExpense,
  onAdjustExpense,
}: ExpenseInspectModalProps) {
  const retainedExpense = useRetainedModalValue(inspectExpense);
  const retainedIsSettled = useRetainedModalValue(
    inspectExpense !== null ? isSettled : null,
  );
  const activeIsSettled = retainedIsSettled ?? false;

  const { isLoadingMeta, revisions, adjustments, metaError } =
    useExpenseInspectMeta(
      retainedExpense?.id ?? null,
      retainedExpense?.groupId ?? null,
    );

  const inspectGroup = retainedExpense
    ? (initialGroups.find((g) => g.id === retainedExpense.groupId) ?? null)
    : null;

  const permissions = retainedExpense
    ? getExpensePermissions({
        expense: retainedExpense,
        group: inspectGroup,
        currentUserId,
      })
    : { canEdit: false, canDelete: false, canLogAdjustment: false };

  return (
    <Dialog
      id="expenses-inspect-dialog"
      open={inspectExpense !== null}
      onClose={onCloseInspect}
      title={retainedExpense?.description ?? "Expense Details"}
      aria-label={retainedExpense?.description ?? "Expense Details"}
      description={
        retainedExpense
          ? `${inspectGroup?.name ?? "Group"} · ${formatShortDate(retainedExpense.expenseDate)}`
          : undefined
      }
      size="md"
      footer={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:justify-end">
          {permissions.canEdit && retainedExpense && onEditExpense && (
            <Button
              id="expenses-inspect-edit-expense-btn"
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Pencil className="h-3.5 w-3.5" aria-hidden="true" />}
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
          )}
          {permissions.canDelete &&
            retainedExpense &&
            onRequestDeleteExpense && (
              <Button
                id="expenses-inspect-delete-expense-btn"
                type="button"
                variant="danger-soft"
                size="sm"
                leftIcon={<Trash2 className="h-3.5 w-3.5" aria-hidden="true" />}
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
            )}
          {permissions.canLogAdjustment && retainedExpense && (
            <Button
              id="expenses-inspect-log-adjustment-btn"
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
            id="expenses-inspect-close-btn"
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
      {retainedExpense && (
        <div className="flex flex-col gap-4">
          {retainedExpense.isLocked && (
            <AlertBanner
              tone="warning"
              title="Immutable Locked Expense"
              description="This expense is locked against edits or deletion. Log an Offsetting Adjustment if a post-close correction is needed."
            />
          )}

          <div className="grid grid-cols-2 gap-3 rounded-panel border border-hairline bg-surface-container-low p-4 text-body-sm">
            <div>
              <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                Total Amount
              </span>
              <span className="font-semibold tabular-nums text-ink">
                {formatMinorUnits(
                  retainedExpense.amountCents,
                  retainedExpense.currency,
                )}
              </span>
            </div>
            <div>
              <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                Paid By
              </span>
              <span className="font-semibold text-ink">
                {retainedExpense.paidBy === currentUserId
                  ? `You (${retainedExpense.payer.fullName})`
                  : retainedExpense.payer.fullName}
              </span>
            </div>
            <div>
              <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                Category
              </span>
              <span className="font-medium text-ink">
                {retainedExpense.category}
              </span>
            </div>
            <div>
              <span className="block text-label-sm font-semibold uppercase tracking-wider text-outline">
                Status
              </span>
              <Badge
                tone={
                  retainedExpense.isLocked
                    ? "neutral"
                    : activeIsSettled
                      ? "success"
                      : "warning"
                }
                size="sm"
              >
                {retainedExpense.isLocked
                  ? "Locked"
                  : activeIsSettled
                    ? "Settled"
                    : "Pending"}
              </Badge>
            </div>
          </div>

          {retainedExpense.receiptUrl && (
            <a
              id="expenses-inspect-receipt-link"
              aria-label="View attached receipt"
              href={`/api/receipts?path=${encodeURIComponent(retainedExpense.receiptUrl)}&format=redirect`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 w-fit items-center gap-1.5 text-xs font-medium text-primary hover:underline"
            >
              <Paperclip className="h-3.5 w-3.5" aria-hidden="true" />
              <span>View attached receipt</span>
            </a>
          )}

          <div className="flex flex-col gap-2">
            <span className="text-label-sm font-semibold uppercase tracking-wider text-outline">
              Point-in-Time Split Snapshot ({retainedExpense.splitMethod})
            </span>
            <ul className="divide-y divide-divider-soft rounded-panel border border-hairline bg-canvas">
              {retainedExpense.splitBreakdown.map((item) => {
                const member = inspectGroup?.members.find(
                  (m) => m.userId === item.userId,
                );
                const memberName = member?.fullName ?? "Group Member";
                return (
                  <li
                    key={item.userId}
                    className="flex items-center justify-between px-4 py-2.5 text-body-sm"
                  >
                    <span className="font-medium text-ink">
                      {item.userId === currentUserId
                        ? `${memberName} (You)`
                        : memberName}
                    </span>
                    <span className="font-semibold tabular-nums text-ink">
                      {formatMinorUnits(
                        item.shareCents,
                        retainedExpense.currency,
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

          <ExpenseInspectActivitySections
            isLocked={retainedExpense.isLocked}
            currency={retainedExpense.currency}
            adjustments={adjustments}
            revisions={revisions}
            isLoadingMeta={isLoadingMeta}
            metaError={metaError}
          />
        </div>
      )}
    </Dialog>
  );
}
