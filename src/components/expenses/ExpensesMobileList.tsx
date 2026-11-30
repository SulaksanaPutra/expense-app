"use client";

import * as React from "react";
import { Lock, Pencil, Plus, RefreshCw, Trash2 } from "lucide-react";
import { Badge, Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  getUserShareCents,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
} from "@/lib/expenses/ledger";
import { formatMinorUnits } from "@/lib/money";
import { getExpenseCategoryVisual } from "./ExpensesFilterBar";
import { formatShortDate } from "./ExpensesTable";

export interface ExpensesMobileListProps {
  filterTransitionKey: string;
  paginatedExpenses: ExpenseLedgerRecord[];
  initialGroups: ExpenseGroupInfo[];
  currentUserId: string;
  hasActiveFilters: boolean;
  cycleLabel: string;
  highlightedExpenseId: string | null;
  onResetFilters: () => void;
  onOpenAddExpense: () => void;
  onInspectExpense: (exp: ExpenseLedgerRecord) => void;
  onEditExpense: (exp: ExpenseLedgerRecord) => void;
  onRequestDeleteExpense: (exp: ExpenseLedgerRecord) => void;
  onAdjustExpense: (exp: ExpenseLedgerRecord) => void;
}

export function ExpensesMobileList({
  filterTransitionKey,
  paginatedExpenses,
  initialGroups,
  currentUserId,
  hasActiveFilters,
  cycleLabel,
  highlightedExpenseId,
  onResetFilters,
  onOpenAddExpense,
  onInspectExpense,
  onEditExpense,
  onRequestDeleteExpense,
  onAdjustExpense,
}: ExpensesMobileListProps) {
  return (
    <div
      key={filterTransitionKey}
      data-testid="expenses-mobile-list"
      className="motion-table-swap divide-y divide-divider-soft md:hidden"
    >
      {paginatedExpenses.length === 0 ? (
        <div className="px-4 py-10 text-center">
          <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
            <p className="text-sm font-semibold text-on-surface">
              No matching expenses in this cycle
            </p>
            <p className="text-body-sm text-outline">
              {initialGroups.length === 0
                ? "Create or join a split group first to start logging shared expenses."
                : hasActiveFilters
                  ? "Try clearing your category pill, ownership, status, or search filters."
                  : `No expenses logged for ${cycleLabel}.`}
            </p>
            {hasActiveFilters ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onResetFilters}
                className="mt-2"
              >
                Reset Filters
              </Button>
            ) : initialGroups.length > 0 ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                onClick={onOpenAddExpense}
                className="mt-2"
              >
                Add Expense
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        paginatedExpenses.map((exp) => {
          const myShareCents = getUserShareCents(exp, currentUserId);
          const isUserPayer = exp.paidBy === currentUserId;
          const netOwedToUser = isUserPayer
            ? exp.amountCents - myShareCents
            : 0;
          const expGroup = initialGroups.find((g) => g.id === exp.groupId);
          const currentMember = expGroup?.members.find(
            (m) => m.userId === currentUserId,
          );
          const isActiveMember = currentMember?.status === "ACTIVE";
          const isGroupAdmin =
            isActiveMember && expGroup?.currentUserRole === "ADMIN";
          const isCreator =
            isActiveMember && exp.createdBy === currentUserId;
          const isGroupArchived = expGroup?.status === "ARCHIVED";
          const canModify =
            !exp.isLocked &&
            !isGroupArchived &&
            (isGroupAdmin || isCreator);

          const shareDisplay = isUserPayer
            ? netOwedToUser > 0
              ? `+${formatMinorUnits(netOwedToUser, exp.currency)}`
              : formatMinorUnits(0, exp.currency)
            : myShareCents > 0
              ? `-${formatMinorUnits(myShareCents, exp.currency)}`
              : formatMinorUnits(0, exp.currency);

          const shareColorClass = isUserPayer
            ? netOwedToUser > 0
              ? "text-emerald-700"
              : "text-outline"
            : myShareCents > 0
              ? "text-red-600"
              : "text-outline";

          const { Icon: CatIcon, iconColor } = getExpenseCategoryVisual(
            exp.category,
          );

          return (
            <div
              key={exp.id}
              data-testid={`expense-mobile-card-${exp.id}`}
              className={cn(
                "flex flex-col gap-2.5 p-4",
                highlightedExpenseId === exp.id && "motion-row-highlight",
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onInspectExpense(exp)}
                      className="truncate text-left text-body-sm font-semibold text-ink hover:underline"
                    >
                      {exp.description}
                    </button>
                    {exp.adjustmentForExpenseId && (
                      <Badge tone="warning" size="sm" className="shrink-0">
                        Adjustment
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-outline">
                    {exp.groupName} · {formatShortDate(exp.expenseDate)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5">
                  <span className={`text-body-sm font-semibold tabular-nums ${shareColorClass}`}>
                    {shareDisplay}
                  </span>
                  <span className="text-xs text-outline tabular-nums">
                    Total {formatMinorUnits(exp.amountCents, exp.currency)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge
                    tone="neutral"
                    size="sm"
                    className="bg-surface-pearl text-on-surface-variant"
                  >
                    <CatIcon className={`h-3 w-3 shrink-0 ${iconColor}`} aria-hidden={true} />
                    <span>{exp.category}</span>
                  </Badge>
                  {exp.isLocked ? (
                    <Badge tone="neutral" size="sm">
                      <Lock className="h-3 w-3" aria-hidden="true" />
                      LOCKED
                    </Badge>
                  ) : exp.isSettledForUser ? (
                    <Badge tone="success" size="sm">
                      Settled
                    </Badge>
                  ) : (
                    <Badge tone="warning" size="sm">
                      Pending
                    </Badge>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  {canModify ? (
                    <>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        leftIcon={<Pencil className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => onEditExpense(exp)}
                        className="h-7 px-2.5 text-xs"
                      >
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="danger-soft"
                        size="sm"
                        leftIcon={<Trash2 className="h-3 w-3" aria-hidden="true" />}
                        onClick={() => onRequestDeleteExpense(exp)}
                        className="h-7 px-2.5 text-xs"
                      >
                        Delete
                      </Button>
                    </>
                  ) : exp.isLocked && !isGroupArchived && isActiveMember ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      leftIcon={<RefreshCw className="h-3 w-3" aria-hidden="true" />}
                      onClick={() => onAdjustExpense(exp)}
                      className="h-7 px-2.5 text-xs"
                    >
                      Adjust
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}
