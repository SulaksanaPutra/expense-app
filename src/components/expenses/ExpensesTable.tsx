"use client";

import * as React from "react";
import {
  CheckCircle2,
  Eye,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import type { DropdownItem, SortDirection } from "@/components/ui";
import {
  getExpensePermissions,
  getUserShareCents,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseSortOption,
  type SimplifiedDebtEdge,
} from "@/utils/expense-ledger";
import { formatMinorUnits } from "@/utils/money";
import type { ExpenseSplitMethod } from "@/types/database";
import { getExpenseCategoryVisual } from "./ExpensesFilterBar";
import { getSettlementDebtKey } from "./RecordSettlementModal";

export function formatSplitLabel(
  method: ExpenseSplitMethod,
  splitBreakdown: ExpenseLedgerRecord["splitBreakdown"],
  currentUserId: string,
): string {
  const count = splitBreakdown.length;
  if (method === "EQUAL") {
    if (count === 2) return "2-Way (50/50)";
    if (count > 0) {
      const pct = 100 / count;
      const pctStr = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
      return `${count}-Way Equal (${pctStr}%)`;
    }
    return "Equal Split";
  }
  if (method === "PERCENTAGE") {
    const userItem = splitBreakdown.find((b) => b.user_id === currentUserId);
    if (userItem?.percentage !== undefined) {
      return `${count}-Way Custom (${userItem.percentage}%)`;
    }
    return `${count}-Way Percentage`;
  }
  if (method === "SHARES") {
    const totalShares = splitBreakdown.reduce(
      (sum, item) => sum + (item.shares ?? 0),
      0,
    );
    const userShares = splitBreakdown.find(
      (b) => b.user_id === currentUserId,
    )?.shares;
    if (totalShares > 0 && userShares !== undefined) {
      return `${userShares}/${totalShares} Shares`;
    }
    return `${count}-Way Shares`;
  }
  return "Itemized Custom";
}

export function formatShortDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export interface ExpensesTableProps {
  paginatedExpenses: ExpenseLedgerRecord[];
  initialGroups: ExpenseGroupInfo[];
  currentUserId: string;
  sortBy: ExpenseSortOption;
  hasActiveFilters: boolean;
  cycleLabel: string;
  activeGroupName?: string | null;
  loadError?: string | null;
  highlightedExpenseId: string | null;
  settleableDebts: SimplifiedDebtEdge[];
  onSortChange: (nextSort: string) => void;
  onResetFilters: () => void;
  onRetry?: () => void;
  onOpenAddExpense: () => void;
  onInspectExpense: (exp: ExpenseLedgerRecord) => void;
  onEditExpense: (exp: ExpenseLedgerRecord) => void;
  onAdjustExpense: (exp: ExpenseLedgerRecord) => void;
  onSettleDebtKey: (debtKey: string) => void;
  onRequestDeleteExpense: (exp: ExpenseLedgerRecord) => void;
}

export function ExpensesTable({
  paginatedExpenses,
  initialGroups,
  currentUserId,
  sortBy,
  hasActiveFilters,
  cycleLabel,
  activeGroupName = null,
  loadError = null,
  highlightedExpenseId,
  settleableDebts,
  onSortChange,
  onResetFilters,
  onRetry,
  onOpenAddExpense,
  onInspectExpense,
  onEditExpense,
  onAdjustExpense,
  onSettleDebtKey,
  onRequestDeleteExpense,
}: ExpensesTableProps) {
  const dateSortDir: SortDirection =
    sortBy === "date-asc" ? "asc" : sortBy === "date-desc" ? "desc" : null;

  return (
    <div className="hidden md:block">
      <Table aria-label="Expenses Ledger" bordered={false}>
        <caption className="sr-only">
          Expenses ledger for {activeGroupName ?? "all active groups"} in{" "}
          {cycleLabel}
        </caption>
        <TableHeader>
          <TableRow>
            <TableHead
              sortable
              sortDirection={dateSortDir}
              onSort={() =>
                onSortChange(
                  sortBy === "date-desc" ? "date-asc" : "date-desc",
                )
              }
              className="py-3 pl-3.5 pr-2"
            >
              DATE
            </TableHead>
            <TableHead className="px-2 py-3">
              MERCHANT &amp; GROUP
            </TableHead>
            <TableHead className="px-2 py-3">CATEGORY</TableHead>
            <TableHead className="px-2 py-3">PAID BY</TableHead>
            <TableHead className="px-2 py-3">SPLIT</TableHead>
            <TableHead className="px-2 py-3 text-right">
              NET IMPACT
            </TableHead>
            <TableHead className="px-2 py-3 text-center">
              STATUS
            </TableHead>
            <TableHead className="py-3 pl-1.5 pr-3 text-center">
              ACTION
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="motion-table-swap text-body-sm">
          {paginatedExpenses.length === 0 ? (
            loadError ? (
              <TableEmpty
                colSpan={8}
                title="Unable to load expenses"
                description={loadError}
                action={
                  onRetry ? (
                    <Button
                      id="expenses-table-retry-btn"
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={onRetry}
                    >
                      Retry
                    </Button>
                  ) : undefined
                }
              />
            ) : hasActiveFilters ? (
              <TableEmpty
                colSpan={8}
                title="No matching expenses"
                description="Try clearing your category, ownership, status, or search filters."
                action={
                  <Button
                    id="expenses-empty-reset-filters-btn"
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={onResetFilters}
                  >
                    Clear all filters
                  </Button>
                }
              />
            ) : (
              <TableEmpty
                colSpan={8}
                title="No expenses in this cycle"
                description={
                  initialGroups.length === 0
                    ? "Create or join a split group first to start logging shared expenses."
                    : `No expenses logged for ${activeGroupName ?? "all active groups"} in ${cycleLabel}.`
                }
                action={
                  initialGroups.length > 0 ? (
                    <Button
                      id="expenses-empty-add-expense-btn"
                      type="button"
                      variant="primary"
                      size="sm"
                      leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
                      onClick={onOpenAddExpense}
                    >
                      Add Expense
                    </Button>
                  ) : undefined
                }
              />
            )
          ) : (
            paginatedExpenses.map((exp) => {
              const myShareCents = getUserShareCents(exp, currentUserId);
              const isUserPayer = exp.paidBy === currentUserId;
              const netOwedToUser = isUserPayer
                ? exp.amountCents - myShareCents
                : 0;

              const { canModify, canAdjust, preferredDebt } =
                getExpensePermissions({
                  expense: exp,
                  groups: initialGroups,
                  currentUserId,
                  settleableDebts,
                });

              const rowMenuItems: DropdownItem[] = [
                {
                  id: "inspect",
                  label: "View Split Details",
                  icon: <Eye className="h-3.5 w-3.5" aria-hidden="true" />,
                  onSelect: () => onInspectExpense(exp),
                },
              ];

              if (canModify) {
                rowMenuItems.push({
                  id: "edit",
                  label: "Edit Expense",
                  icon: <Pencil className="h-3.5 w-3.5" aria-hidden="true" />,
                  onSelect: () => onEditExpense(exp),
                });
              } else if (canAdjust) {
                rowMenuItems.push({
                  id: "adjust",
                  label: "Log Adjustment",
                  icon: (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  ),
                  onSelect: () => onAdjustExpense(exp),
                });
              }

              if (preferredDebt) {
                rowMenuItems.push({
                  id: "settle",
                  label: "Settle Group Balance",
                  icon: (
                    <CheckCircle2
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                  ),
                  onSelect: () => onSettleDebtKey(getSettlementDebtKey(preferredDebt)),
                });
              }

              if (canModify) {
                rowMenuItems.push(
                  { id: "delete-divider", separator: true },
                  {
                    id: "delete",
                    label: "Delete Expense",
                    danger: true,
                    icon: (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    ),
                    onSelect: () => onRequestDeleteExpense(exp),
                  },
                );
              }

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
                  ? "text-danger"
                  : "text-outline";

              const { Icon, iconColor } = getExpenseCategoryVisual(exp.category);

              return (
                <TableRow
                  key={exp.id}
                  data-testid={`expense-row-${exp.id}`}
                  onClick={() => onInspectExpense(exp)}
                  className={
                    highlightedExpenseId === exp.id
                      ? "motion-row-highlight"
                      : undefined
                  }
                >
                  <TableCell className="whitespace-nowrap py-3 pl-3.5 pr-2 text-xs font-medium text-outline tabular-nums">
                    {formatShortDate(exp.expenseDate)}
                  </TableCell>
                  <TableCell className="min-w-28 max-w-40 px-2 py-3">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate font-semibold text-ink">
                        {exp.description}
                      </span>
                      {exp.adjustmentForExpenseId && (
                        <Badge tone="warning" size="sm">
                          Adjustment
                        </Badge>
                      )}
                    </div>
                    <div className="truncate text-xs text-outline">
                      {exp.groupName}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-3">
                    <Badge
                      tone="neutral"
                      size="sm"
                      className="bg-surface-pearl text-on-surface-variant"
                    >
                      <Icon className={`h-3 w-3 shrink-0 ${iconColor}`} aria-hidden={true} />
                      <span>{exp.category}</span>
                    </Badge>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-3">
                    <div className="flex items-center gap-2">
                      <Avatar name={exp.payerName} size="sm" />
                      <span
                        title={isUserPayer ? "You" : exp.payerName}
                        className="max-w-28 truncate font-medium text-ink"
                      >
                        {isUserPayer ? "You" : exp.payerName}
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-28 truncate whitespace-nowrap px-2 py-3 text-xs font-medium text-on-surface-variant">
                    {formatSplitLabel(
                      exp.splitMethod,
                      exp.splitBreakdown,
                      currentUserId,
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-3 text-right tabular-nums">
                    <div className={`font-semibold ${shareColorClass}`}>
                      {shareDisplay}
                    </div>
                    <div className="text-label-sm font-normal text-outline tabular-nums">
                      Total {formatMinorUnits(exp.amountCents, exp.currency)}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-nowrap px-2 py-3 text-center">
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
                  </TableCell>
                  <TableCell
                    className="whitespace-nowrap py-3 pl-1.5 pr-3 text-center"
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                  >
                    <Dropdown
                      id={`expense-row-action-${exp.id}`}
                      variant="action-menu"
                      align="right"
                      triggerAriaLabel={`Actions for ${exp.description}`}
                      items={rowMenuItems}
                    />
                  </TableCell>
                </TableRow>
              );
            })
          )}
        </TableBody>
      </Table>
    </div>
  );
}
