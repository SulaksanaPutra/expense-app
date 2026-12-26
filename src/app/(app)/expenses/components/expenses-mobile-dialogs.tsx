"use client";
import type { ListExpensesRequest } from "@/dto/expenses";
import type { SelectOptionProps } from "@/components/ui/select";

import * as React from "react";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Pencil,
  RefreshCw,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { getSettlementDebtKey } from "@/components/shared/record-settlement-modal";
import { Button } from "@/components/ui/button";
import { Dialog, useRetainedModalValue } from "@/components/ui/dialog";
import { Select } from "@/components/ui/select";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import { stepCycleSlug } from "@/utils/cycles";
import { formatMinorUnits } from "@/utils/money";
import {
  formatMobileDate,
  OWNERSHIP_OPTIONS,
  SORT_OPTIONS,
  STATUS_OPTIONS,
} from "@/app/(app)/expenses/utils/expenses-category-visuals";

export interface ExpensesMobileDialogsProps {
  activeCycle: string;
  cycleShortLabel: string;
  cycleLabel: string;
  filterDialogOpen: boolean;
  onCloseFilterDialog: () => void;
  selectedCategory: string;
  categoryOptions: SelectOptionProps[];
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  onCategoryChange: (cat: string) => void;
  onCycleChange: (nextCycle: string) => void;
  onOwnershipChange: (nextOwnership: string) => void;
  onStatusChange: (nextStatus: string) => void;
  onSortChange: (nextSort: string) => void;
  onResetFilters: () => void;
  onExportCsv: () => void;
  actionExpense: ExpenseResource | null;
  actionGroupName?: string;
  actionPermissions: {
    canModify: boolean;
    canAdjust: boolean;
    preferredDebt: GroupDebtResource | null;
  } | null;
  onCloseActionDialog: () => void;
  onInspectExpense: (exp: ExpenseResource) => void;
  onEditExpense: (exp: ExpenseResource) => void;
  onAdjustExpense: (exp: ExpenseResource) => void;
  onSettleDebtKey: (debtKey: string) => void;
  onRequestDeleteExpense: (exp: ExpenseResource) => void;
}

export function ExpensesMobileDialogs({
  activeCycle,
  cycleShortLabel,
  cycleLabel,
  filterDialogOpen,
  onCloseFilterDialog,
  selectedCategory,
  categoryOptions,
  ownershipFilter,
  statusFilter,
  sortBy,
  onCategoryChange,
  onCycleChange,
  onOwnershipChange,
  onStatusChange,
  onSortChange,
  onResetFilters,
  onExportCsv,
  actionExpense,
  actionGroupName,
  actionPermissions,
  onCloseActionDialog,
  onInspectExpense,
  onEditExpense,
  onAdjustExpense,
  onSettleDebtKey,
  onRequestDeleteExpense,
}: ExpensesMobileDialogsProps) {
  const retainedActionExpense = useRetainedModalValue(actionExpense);
  const retainedActionGroupName = useRetainedModalValue(
    actionExpense !== null ? (actionGroupName ?? "Group") : null,
  );
  const retainedActionPermissions = useRetainedModalValue(actionPermissions);

  return (
    <>
      <Dialog
        id="expenses-mobile-filter-dialog"
        open={filterDialogOpen}
        onClose={onCloseFilterDialog}
        title="Filter & Sort Ledger"
        description={`Refine expenses for ${cycleLabel}.`}
        size="sm"
        footer={
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-between">
            <Button
              id="expenses-mobile-filter-reset-btn"
              type="button"
              variant="ghost"
              size="sm"
              leftIcon={
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              }
              onClick={onResetFilters}
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              Clear all filters
            </Button>
            <Button
              id="expenses-mobile-filter-done-btn"
              type="button"
              variant="primary"
              size="sm"
              onClick={onCloseFilterDialog}
              className="h-11 w-full sm:h-9 sm:w-auto"
            >
              Done
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <Select
            id="expenses-mobile-ownership-select"
            label="Ownership"
            options={OWNERSHIP_OPTIONS}
            value={ownershipFilter}
            onChange={onOwnershipChange}
          />
          <Select
            id="expenses-mobile-status-select"
            label="Status"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onChange={onStatusChange}
          />
          <Select
            id="expenses-mobile-sort-select"
            label="Sort By"
            options={SORT_OPTIONS}
            value={sortBy}
            onChange={onSortChange}
          />
          <Select
            id="expenses-mobile-category-select"
            label="Category"
            options={categoryOptions}
            value={selectedCategory}
            onChange={onCategoryChange}
          />
          <div className="flex flex-col gap-1.5">
            <span
              id="expenses-mobile-cycle-label"
              className="text-xs font-medium text-on-surface-variant"
            >
              Billing Cycle
            </span>
            <div
              role="group"
              aria-labelledby="expenses-mobile-cycle-label"
              className="flex h-10 items-center justify-between rounded-pill border border-hairline bg-surface-container-lowest px-2"
            >
              <Button
                id="expenses-mobile-cycle-prev-btn"
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Previous billing cycle"
                onClick={() => onCycleChange(stepCycleSlug(activeCycle, -1))}
                className="h-7 w-7 shrink-0 p-0 text-outline"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </Button>
              <span
                id="expenses-mobile-cycle-current"
                className="text-sm font-medium text-ink tabular-nums"
              >
                {cycleShortLabel}
              </span>
              <Button
                id="expenses-mobile-cycle-next-btn"
                type="button"
                variant="ghost"
                size="sm"
                aria-label="Next billing cycle"
                onClick={() => onCycleChange(stepCycleSlug(activeCycle, 1))}
                className="h-7 w-7 shrink-0 p-0 text-outline"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
          <div className="border-t border-divider-soft pt-3">
            <Button
              id="expenses-mobile-export-csv-btn"
              type="button"
              variant="secondary"
              size="md"
              fullWidth
              className="h-11 sm:h-10"
              leftIcon={
                <Download className="h-4 w-4 text-outline" aria-hidden="true" />
              }
              onClick={() => {
                onExportCsv();
                onCloseFilterDialog();
              }}
            >
              Export CSV
            </Button>
          </div>
        </div>
      </Dialog>

      <Dialog
        id="expenses-mobile-action-dialog"
        open={actionExpense !== null}
        onClose={onCloseActionDialog}
        title={retainedActionExpense?.description ?? "Expense Actions"}
        aria-label={retainedActionExpense?.description ?? "Expense Actions"}
        description={
          retainedActionExpense
            ? `${retainedActionGroupName ?? "Group"} · ${formatMobileDate(retainedActionExpense.expenseDate)} · ${formatMinorUnits(retainedActionExpense.amountCents, retainedActionExpense.currency)}`
            : undefined
        }
        size="sm"
        footer={
          <Button
            id="expenses-mobile-action-close-btn"
            type="button"
            variant="secondary"
            size="sm"
            onClick={onCloseActionDialog}
            className="h-11 w-full sm:h-9 sm:w-auto"
          >
            Close
          </Button>
        }
      >
        {retainedActionExpense && retainedActionPermissions && (
          <div className="flex flex-col gap-2">
            <Button
              id="expenses-mobile-action-view-btn"
              type="button"
              variant="secondary"
              size="md"
              fullWidth
              leftIcon={
                <Eye className="h-4 w-4 text-outline" aria-hidden="true" />
              }
              onClick={() => {
                if (!actionExpense) return;
                const target = actionExpense;
                onCloseActionDialog();
                onInspectExpense(target);
              }}
              className="justify-start"
            >
              View Split Details
            </Button>

            {retainedActionPermissions.canModify && (
              <Button
                id="expenses-mobile-action-edit-btn"
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                leftIcon={
                  <Pencil className="h-4 w-4 text-outline" aria-hidden="true" />
                }
                onClick={() => {
                  if (!actionExpense) return;
                  const target = actionExpense;
                  onCloseActionDialog();
                  onEditExpense(target);
                }}
                className="justify-start"
              >
                Edit Expense
              </Button>
            )}

            {retainedActionPermissions.canAdjust && (
              <Button
                id="expenses-mobile-action-adjust-btn"
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                leftIcon={
                  <RefreshCw
                    className="h-4 w-4 text-outline"
                    aria-hidden="true"
                  />
                }
                onClick={() => {
                  if (!actionExpense) return;
                  const target = actionExpense;
                  onCloseActionDialog();
                  onAdjustExpense(target);
                }}
                className="justify-start"
              >
                Log Adjustment
              </Button>
            )}

            {retainedActionPermissions.preferredDebt && (
              <Button
                id="expenses-mobile-action-settle-btn"
                type="button"
                variant="secondary"
                size="md"
                fullWidth
                leftIcon={
                  <CheckCircle2
                    className="h-4 w-4 text-emerald-600"
                    aria-hidden="true"
                  />
                }
                onClick={() => {
                  if (!actionPermissions?.preferredDebt) return;
                  const debtKey = getSettlementDebtKey(
                    actionPermissions.preferredDebt,
                  );
                  onCloseActionDialog();
                  onSettleDebtKey(debtKey);
                }}
                className="justify-start"
              >
                Settle Group Balance
              </Button>
            )}

            {retainedActionPermissions.canModify && (
              <Button
                id="expenses-mobile-action-delete-btn"
                type="button"
                variant="danger-soft"
                size="md"
                fullWidth
                leftIcon={<Trash2 className="h-4 w-4" aria-hidden="true" />}
                onClick={() => {
                  if (!actionExpense) return;
                  const target = actionExpense;
                  onCloseActionDialog();
                  onRequestDeleteExpense(target);
                }}
                className="mt-1 justify-start"
              >
                Delete Expense
              </Button>
            )}
          </div>
        )}
      </Dialog>
    </>
  );
}
