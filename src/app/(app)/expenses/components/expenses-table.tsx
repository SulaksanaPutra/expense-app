"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ListExpensesRequest } from "@/dto/expenses";

import * as React from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupDebtResource } from "@/dto/group-debts";
import { isGroupSettledForUser } from "@/app/(app)/expenses/utils/expenses-rollup";
import { ExpensesTableRow } from "@/app/(app)/expenses/components/expenses-table-row";


export interface ExpensesTableProps {
  isLoading?: boolean;
  paginatedExpenses: ExpenseResource[];
  initialGroups: { id: string; name: string; slug: string; status: GroupResource["status"]; baseCurrency: string; splitMode: GroupResource["splitMode"]; operationalBudgetCents: number | null; billingCycleAnchorDay: number; cycleResetDay?: number; autoSettleOnReset?: boolean; currentUserRole?: GroupResource["currentUserRole"]; currentUserStatus?: GroupMemberResource["status"] | null; members: Array<{ userId: string; fullName: string; avatarUrl?: string | null; status: GroupMemberResource["status"] }> }[];
  balances: GroupBalanceResource[];
  currentUserId: string;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  hasActiveFilters: boolean;
  cycleLabel: string;
  activeGroupName?: string | null;
  loadError?: string | null;
  highlightedExpenseId: string | null;
  settleableDebts: GroupDebtResource[];
  onSortChange: (nextSort: string) => void;
  onResetFilters: () => void;
  onRetry?: () => void;
  onOpenAddExpense: () => void;
  onInspectExpense: (exp: ExpenseResource) => void;
  onEditExpense: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  onSettleDebtKey: (debtKey: string) => void;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
}

export function ExpensesTable({
  isLoading = false,
  paginatedExpenses,
  initialGroups,
  balances,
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
  const dateSortDir: "asc" | "desc" | null =
    sortBy === "date-asc" ? "asc" : sortBy === "date-desc" ? "desc" : null;

  const groupById = React.useMemo(
    () => new Map(initialGroups.map((g) => [g.id, g])),
    [initialGroups],
  );

  return (
    <div className="hidden md:block">
      <Table id="expenses-ledger-table" aria-label="Expenses Ledger" bordered={false}>
        <caption className="sr-only">
          Expenses ledger for {activeGroupName ?? "all active groups"} in{" "}
          {cycleLabel}
        </caption>
        <TableHeader>
          <TableRow>
            <TableHead
              id="expenses-table-sort-date"
              sortable
              sortDirection={dateSortDir}
              aria-label="Sort by date"
              onSort={() =>
                onSortChange(sortBy === "date-desc" ? "date-asc" : "date-desc")
              }
              className="py-3 pl-3.5 pr-2"
            >
              DATE
            </TableHead>
            <TableHead className="px-2 py-3">MERCHANT &amp; GROUP</TableHead>
            <TableHead className="px-2 py-3">CATEGORY</TableHead>
            <TableHead className="px-2 py-3">PAID BY</TableHead>
            <TableHead className="px-2 py-3">SPLIT</TableHead>
            <TableHead className="px-2 py-3 text-right">NET IMPACT</TableHead>
            <TableHead className="px-2 py-3 text-center">STATUS</TableHead>
            <TableHead className="py-3 pl-1.5 pr-3 text-center">
              ACTION
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody className="motion-table-swap text-body-sm">
          {isLoading ? (
            [0, 1, 2, 3, 4].map((idx) => (
              <TableRow
                key={idx}
                data-testid={idx === 0 ? "expenses-table-loading" : undefined}
                aria-hidden={idx > 0 ? true : undefined}
              >
                <TableCell className="py-3.5 pl-3.5 pr-2">
                  <div className="h-4 w-16 animate-pulse rounded-full bg-hairline/70" />
                </TableCell>
                <TableCell className="px-2 py-3.5">
                  <div className="space-y-1.5">
                    <div className="h-4 w-36 animate-pulse rounded-full bg-hairline" />
                    <div className="h-3 w-24 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                </TableCell>
                <TableCell className="px-2 py-3.5">
                  <div className="h-6 w-20 animate-pulse rounded-full bg-surface-container-low" />
                </TableCell>
                <TableCell className="px-2 py-3.5">
                  <div className="h-4 w-24 animate-pulse rounded-full bg-hairline/70" />
                </TableCell>
                <TableCell className="px-2 py-3.5">
                  <div className="h-4 w-16 animate-pulse rounded-full bg-hairline/70" />
                </TableCell>
                <TableCell className="px-2 py-3.5 text-right">
                  <div className="ml-auto h-4 w-16 animate-pulse rounded-full bg-hairline" />
                </TableCell>
                <TableCell className="px-2 py-3.5 text-center">
                  <div className="mx-auto h-5 w-16 animate-pulse rounded-full bg-surface-container-low" />
                </TableCell>
                <TableCell className="py-3.5 pl-1.5 pr-3 text-center">
                  <div className="mx-auto h-6 w-6 animate-pulse rounded-full bg-surface-container-low" />
                </TableCell>
              </TableRow>
            ))
          ) : paginatedExpenses.length === 0 ? (
            loadError ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <p className="text-sm font-semibold text-on-surface">
                      Unable to load expenses
                    </p>
                    <p className="text-body-sm text-outline">{loadError}</p>
                    {onRetry && (
                      <div className="mt-2">
                        <Button
                          id="expenses-table-retry-btn"
                          type="button"
                          variant="secondary"
                          size="sm"
                          aria-label="Retry"
                          onClick={onRetry}
                        >
                          Retry
                        </Button>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            ) : hasActiveFilters ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <p className="text-sm font-semibold text-on-surface">
                      No matching expenses
                    </p>
                    <p className="text-body-sm text-outline">
                      Try clearing your category, ownership, status, or search filters.
                    </p>
                    <div className="mt-2">
                      <Button
                        id="expenses-empty-reset-filters-btn"
                        type="button"
                        variant="secondary"
                        size="sm"
                        aria-label="Clear all filters"
                        onClick={onResetFilters}
                      >
                        Clear all filters
                      </Button>
                    </div>
                  </div>
                </td>
              </tr>
            ) : (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center">
                  <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
                    <p className="text-sm font-semibold text-on-surface">
                      No expenses in this cycle
                    </p>
                    <p className="text-body-sm text-outline">
                      {initialGroups.length === 0
                        ? "Create or join a split group first to start logging shared expenses."
                        : `No expenses logged for ${activeGroupName ?? "all active groups"} in ${cycleLabel}.`}
                    </p>
                    {initialGroups.length > 0 && (
                      <div className="mt-2">
                        <Button
                          id="expenses-empty-add-expense-btn"
                          type="button"
                          variant="primary"
                          size="sm"
                          aria-label="Add Expense"
                          leftIcon={
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          }
                          onClick={onOpenAddExpense}
                        >
                          Add Expense
                        </Button>
                      </div>
                    )}
                  </div>
                </td>
              </tr>
            )
          ) : (
            paginatedExpenses.map((exp) => (
              <ExpensesTableRow
                key={exp.id}
                expense={exp}
                group={groupById.get(exp.groupId)}
                currentUserId={currentUserId}
                isSettled={isGroupSettledForUser(
                  exp.groupId,
                  currentUserId,
                  balances,
                  settleableDebts,
                )}
                isHighlighted={highlightedExpenseId === exp.id}
                settleableDebts={settleableDebts}
                onInspectExpense={onInspectExpense}
                onEditExpense={onEditExpense}
                onAdjustExpense={onAdjustExpense}
                onSettleDebtKey={onSettleDebtKey}
                onRequestDeleteExpense={onRequestDeleteExpense}
              />
            ))
          )}
        </TableBody>
      </Table>
    </div>
  );
}
