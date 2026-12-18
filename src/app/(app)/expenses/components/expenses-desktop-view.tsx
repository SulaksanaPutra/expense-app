"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { ListExpensesRequest } from "@/dto/expenses";

import * as React from "react";
import { Download, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Pagination } from "@/components/ui/pagination";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupDebtResource } from "@/dto/group-debts";
import { ExpensesFilterBar } from "@/app/(app)/expenses/components/expenses-filter-bar";
import { ExpensesKpiRow } from "@/app/(app)/expenses/components/expenses-kpi-row";
import { ExpensesTable } from "@/app/(app)/expenses/components/expenses-table";

export interface ExpensesDesktopViewProps {
  isLoading?: boolean;
  kpi: ReturnType<typeof computeExpensesKpiSummary>;
  cycleLabel: string;
  cycleShortLabel: string;
  prevCycleShort: string;
  activeGroupName: string;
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
  cycleClosed: boolean;
  expenses: ExpenseResource[];
  paginatedExpenses: ExpenseResource[];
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
  balances: GroupBalanceResource[];
  currentUserId: string;
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  searchQuery: string;
  hasActiveFilters: boolean;
  loadError: string | null;
  highlightedExpenseId: string | null;
  settleableDebts: GroupDebtResource[];
  currentPage: number;
  totalPages: number;
  totalFilteredItems: number;
  pageSize: number;
  onRequestCloseCycle: () => void;
  onExportCsv: () => void;
  onSettleNow: () => void;
  onCategoryChange: (cat: string) => void;
  onOwnershipChange: (next: string) => void;
  onStatusChange: (next: string) => void;
  onSortChange: (next: string) => void;
  onClearSearch: () => void;
  onResetFilters: () => void;
  onRetry: () => void;
  onOpenAddExpense: () => void;
  onInspectExpense: (exp: ExpenseResource) => void;
  onEditExpense: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  onSettleDebtKey: (debtKey: string) => void;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
  onPageChange: (page: number) => void;
}

export function ExpensesDesktopView({
  isLoading = false,
  kpi,
  cycleLabel,
  cycleShortLabel,
  prevCycleShort,
  activeGroupName,
  activeLedgerGroup,
  cycleClosed,
  expenses,
  paginatedExpenses,
  initialGroups,
  balances,
  currentUserId,
  selectedCategory,
  ownershipFilter,
  statusFilter,
  sortBy,
  searchQuery,
  hasActiveFilters,
  loadError,
  highlightedExpenseId,
  settleableDebts,
  currentPage,
  totalPages,
  totalFilteredItems,
  pageSize,
  onRequestCloseCycle,
  onExportCsv,
  onSettleNow,
  onCategoryChange,
  onOwnershipChange,
  onStatusChange,
  onSortChange,
  onClearSearch,
  onResetFilters,
  onRetry,
  onOpenAddExpense,
  onInspectExpense,
  onEditExpense,
  onAdjustExpense,
  onSettleDebtKey,
  onRequestDeleteExpense,
  onPageChange,
}: ExpensesDesktopViewProps) {
  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
            Expenses Ledger
          </h1>
          <p className="mt-0.5 text-sm text-outline tabular-nums">
            {isLoading ? (
              <>
                Loading expenses · {activeGroupName} · {cycleLabel}
              </>
            ) : (
              <>
                {kpi.transactionCount} shared{" "}
                {kpi.transactionCount === 1 ? "expense" : "expenses"} ·{" "}
                {activeGroupName} · {cycleLabel}
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
          {activeLedgerGroup &&
            activeLedgerGroup.currentUserRole === "ADMIN" &&
            activeLedgerGroup.status !== "ARCHIVED" &&
            !cycleClosed && (
              <Button
                id="expenses-close-lock-cycle-btn"
                type="button"
                variant="secondary"
                size="md"
                leftIcon={
                  <Lock className="h-4 w-4 text-outline" aria-hidden="true" />
                }
                onClick={onRequestCloseCycle}
              >
                Close &amp; Lock Cycle
              </Button>
            )}
          <Button
            id="expenses-export-csv-btn"
            type="button"
            variant="secondary"
            size="md"
            leftIcon={
              <Download className="h-4 w-4 text-outline" aria-hidden="true" />
            }
            onClick={onExportCsv}
          >
            Export CSV
          </Button>
        </div>
      </section>

      <div
        className={
          isLoading ? "opacity-60 transition-opacity" : "transition-opacity"
        }
      >
        <ExpensesKpiRow
          kpi={kpi}
          filteredCount={totalFilteredItems}
          cycleShortLabel={cycleShortLabel}
          prevCycleShort={prevCycleShort}
          hasSettleableDebts={settleableDebts.length > 0}
          onSettleNow={onSettleNow}
        />
      </div>

      <div className="motion-page-reveal motion-stagger-1 flex flex-col gap-6">
        <ExpensesFilterBar
          transactionCount={kpi.transactionCount}
          filteredCount={totalFilteredItems}
          cycleScopedExpenses={expenses}
          selectedCategory={selectedCategory}
          ownershipFilter={ownershipFilter}
          statusFilter={statusFilter}
          sortBy={sortBy}
          searchQuery={searchQuery}
          onCategoryChange={onCategoryChange}
          onOwnershipChange={onOwnershipChange}
          onStatusChange={onStatusChange}
          onSortChange={onSortChange}
          onClearSearch={onClearSearch}
          onResetFilters={onResetFilters}
        />

        <Card
          variant="section"
          padding="none"
          data-tour="expenses-table"
          className="overflow-hidden tabular-nums"
        >
          <ExpensesTable
            isLoading={isLoading}
            paginatedExpenses={paginatedExpenses}
            initialGroups={initialGroups}
            balances={balances}
            currentUserId={currentUserId}
            sortBy={sortBy}
            hasActiveFilters={hasActiveFilters}
            cycleLabel={cycleLabel}
            activeGroupName={activeGroupName}
            loadError={loadError}
            highlightedExpenseId={highlightedExpenseId}
            settleableDebts={settleableDebts}
            onSortChange={onSortChange}
            onResetFilters={onResetFilters}
            onRetry={onRetry}
            onOpenAddExpense={onOpenAddExpense}
            onInspectExpense={onInspectExpense}
            onEditExpense={onEditExpense}
            onAdjustExpense={onAdjustExpense}
            onSettleDebtKey={onSettleDebtKey}
            onRequestDeleteExpense={onRequestDeleteExpense}
          />

          <div className="border-t border-hairline bg-canvas px-4 py-3.5 md:px-6">
            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              totalItems={totalFilteredItems}
              pageSize={pageSize}
              itemLabel="itemized expenses"
              onPageChange={onPageChange}
              className="pt-0"
            />
          </div>
        </Card>
      </div>
    </div>
  );
}
