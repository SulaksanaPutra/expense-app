"use client";

import * as React from "react";
import { Plus } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Button } from "@/components/ui/button";
import { DateInput } from "@/components/ui/date-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { SelectOptionProps } from "@/components/ui/select";
import { InfoNote } from "@/components/ui/info-note";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseResource } from "@/dto/expenses";
import {
  SUPPORTED_CURRENCIES,
  formatMinorUnits,
  getCurrencyMinorDigits,
  getCurrencySymbol,
} from "@/utils/money";

export interface ExpenseBasicsFieldsProps {
  isEditMode: boolean;
  isAdjustmentMode: boolean;
  isLockedExpense: boolean;
  isFormerMemberInSelectedGroup: boolean;
  isExpenseCreationBlockedByPolicy: boolean;
  isReadOnly: boolean;
  expense: ExpenseResource | null;
  selectedGroup:
    | ((Pick<
        GroupResource,
        "id" | "name" | "status" | "groupType" | "baseCurrency"
      > &
        Partial<
          Pick<
            GroupResource,
            "slug" | "category" | "splitMode" | "currentUserRole"
          >
        > & {
          currentUserStatus?: ShellMembershipResource["status"] | null;
          activeSplitCount: number;
        }) & {
        members?: Array<{
          id: string;
          fullName: string;
          email?: string;
          avatarUrl?: string | null;
          sharePercentage?: number;
          shareUnits?: number;
        }>;
        allowAnyMemberAddExpense?: boolean;
        requireReceiptOver100?: boolean;
      })
    | null;
  nonArchivedGroupCount: number;
  serverError: string | null;
  description: string;
  descriptionError?: string;
  amountInput: string;
  amountError?: string;
  expenseDate: string;
  dateError?: string;
  effectiveEntryCurrency: string;
  baseCurrency: string;
  isForeignEntry: boolean;
  effectiveBaseAmountCents: number | null;
  activeFxRate: number;
  isLoadingFx: boolean;
  selectedGroupId: string;
  groupOptions: SelectOptionProps[];
  groupTouched: boolean;
  category: string;
  categoryOptions: SelectOptionProps[];
  paidBy: string;
  memberOptions: SelectOptionProps[];
  onSwitchToAdjustment?: () => void;
  onOpenCreateGroup: () => void;
  onDescriptionChange: (val: string) => void;
  onDescriptionBlur: () => void;
  onAmountChange: (val: string) => void;
  onAmountBlur: () => void;
  onCurrencyChange: (val: string) => void;
  onDateChange: (val: string) => void;
  onDateBlur: () => void;
  onGroupChange: (val: string) => void;
  onCategoryChange: (val: string) => void;
  onPaidByChange: (val: string) => void;
}

export function ExpenseBasicsFields({
  isEditMode,
  isAdjustmentMode,
  isLockedExpense,
  isFormerMemberInSelectedGroup,
  isExpenseCreationBlockedByPolicy,
  isReadOnly,
  expense,
  selectedGroup,
  nonArchivedGroupCount,
  serverError,
  description,
  descriptionError,
  amountInput,
  amountError,
  expenseDate,
  dateError,
  effectiveEntryCurrency,
  baseCurrency,
  isForeignEntry,
  effectiveBaseAmountCents,
  activeFxRate,
  isLoadingFx,
  selectedGroupId,
  groupOptions,
  groupTouched,
  category,
  categoryOptions,
  paidBy,
  memberOptions,
  onSwitchToAdjustment,
  onOpenCreateGroup,
  onDescriptionChange,
  onDescriptionBlur,
  onAmountChange,
  onAmountBlur,
  onCurrencyChange,
  onDateChange,
  onDateBlur,
  onGroupChange,
  onCategoryChange,
  onPaidByChange,
}: ExpenseBasicsFieldsProps) {
  return (
    <>
      {isLockedExpense && (
        <AlertBanner
          id="expense-modal-locked-banner"
          aria-label="Expense is locked"
          tone="warning"
          title="Expense is locked"
          description="This expense is covered by a closed billing cycle or pairwise settlement watermark and cannot be edited."
          action={
            onSwitchToAdjustment ? (
              <Button
                id="expense-modal-log-adjustment-btn"
                type="button"
                variant="secondary"
                size="sm"
                aria-label="Log Adjustment"
                onClick={onSwitchToAdjustment}
              >
                Log Adjustment
              </Button>
            ) : undefined
          }
        />
      )}
      {isAdjustmentMode && expense && (
        <AlertBanner
          id="expense-modal-adjustment-banner"
          tone="info"
          title="Offsetting Adjustment Mode"
          description={`This entry is linked to locked expense "${expense.description}" (${formatMinorUnits(expense.amountCents, expense.currency)}). Enter a negative amount to reverse or reduce it, or a positive amount to add a correction.`}
        />
      )}
      {isFormerMemberInSelectedGroup && (
        <AlertBanner
          id="expense-modal-former-member-banner"
          tone="warning"
          title="Former members cannot log expenses"
          description="You have FORMER_MEMBER status in this group and are excluded from new splits."
        />
      )}
      {isExpenseCreationBlockedByPolicy && (
        <AlertBanner
          id="expense-modal-policy-blocked-banner"
          tone="warning"
          title="Only group admins can add expenses"
          description="This group's policy restricts adding new expenses to Group Owners/Admins."
        />
      )}
      {serverError && (
        <AlertBanner
          id="expense-modal-server-error-banner"
          tone="error"
          title="Could not save expense"
          description={serverError}
        />
      )}
      {nonArchivedGroupCount === 0 && (
        <AlertBanner
          id="expense-modal-no-groups-banner"
          aria-label="No active split groups"
          tone="warning"
          title="No active split groups"
          description="Create a group right here to start splitting this expense."
          action={
            <Button
              id="expense-modal-create-group-btn"
              type="button"
              size="sm"
              variant="primary"
              aria-label="Create a group first"
              leftIcon={<Plus className="h-3.5 w-3.5" aria-hidden="true" />}
              onClick={onOpenCreateGroup}
            >
              Create a group first
            </Button>
          }
        />
      )}
      {isEditMode && (
        <InfoNote tone="info" className="mb-3">
          Saving changes recalculates member balances and records a revision in
          the group&apos;s Audit Log.
        </InfoNote>
      )}

      <div data-modal-tour="basics" className="flex flex-col gap-4">
        <Input
          id="expense-modal-description-input"
          label="Merchant / Description"
          aria-label="Merchant / Description"
          name="description"
          required
          autoFocus
          data-autofocus="true"
          placeholder="e.g., Whole Foods Market"
          value={description}
          onChange={(e) => onDescriptionChange(e.target.value)}
          onBlur={onDescriptionBlur}
          error={descriptionError}
          disabled={isReadOnly}
        />

        <div className="flex flex-col gap-2">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <Input
                  id="expense-modal-amount-input"
                  label="Amount"
                  aria-label="Amount"
                  name="amount"
                  type="text"
                  inputMode="decimal"
                  required
                  prefix={getCurrencySymbol(effectiveEntryCurrency)}
                  suffix={isAdjustmentMode ? baseCurrency : undefined}
                  placeholder={
                    getCurrencyMinorDigits(effectiveEntryCurrency) === 0
                      ? "0"
                      : "0.00"
                  }
                  value={amountInput}
                  onChange={(e) => onAmountChange(e.target.value)}
                  onBlur={onAmountBlur}
                  error={amountError}
                  disabled={isReadOnly}
                  className="font-semibold tabular-nums"
                />
              </div>
              {!isAdjustmentMode && (
                <div className="w-24 shrink-0">
                  <Select
                    id="expense-modal-currency-select"
                    label="Currency"
                    aria-label="Paid currency"
                    options={SUPPORTED_CURRENCIES.map((c) => ({
                      value: c.code,
                      label: c.code,
                      description: c.label,
                    }))}
                    value={effectiveEntryCurrency}
                    onChange={onCurrencyChange}
                    disabled={isReadOnly || !selectedGroup}
                    className="h-11 px-2.5 text-xs font-semibold"
                  />
                </div>
              )}
            </div>

            <DateInput
              id="expense-modal-date-input"
              label="Date"
              aria-label="Date"
              name="expense_date"
              required
              value={expenseDate}
              onChange={onDateChange}
              onBlur={onDateBlur}
              error={dateError}
              disabled={isReadOnly}
            />
          </div>

          {isForeignEntry && (
            <div
              data-testid="expense-modal-fx-preview"
              className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-container-low px-3 py-2 text-xs"
            >
              <span className="text-outline">
                Converted to group currency ({baseCurrency}):{" "}
                <span className="font-semibold text-on-surface tabular-nums">
                  {formatMinorUnits(
                    effectiveBaseAmountCents ?? 0,
                    baseCurrency,
                  )}
                </span>
              </span>
              <span className="font-mono text-label-sm text-outline tabular-nums">
                {isLoadingFx
                  ? "Fetching rate..."
                  : `1 ${effectiveEntryCurrency} = ${activeFxRate} ${baseCurrency}`}
              </span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <Select
            id="expense-modal-group-select"
            label="Split Group"
            aria-label="Split Group"
            placeholder="Select a split group..."
            options={groupOptions}
            value={selectedGroupId}
            onChange={onGroupChange}
            disabled={
              isEditMode || isAdjustmentMode || nonArchivedGroupCount === 0
            }
            error={
              groupTouched && !selectedGroup
                ? "Select a split group."
                : undefined
            }
          />
          <Select
            id="expense-modal-category-select"
            label="Category"
            aria-label="Category"
            options={categoryOptions}
            value={category}
            onChange={onCategoryChange}
            disabled={isReadOnly}
          />
        </div>

        <Select
          id="expense-modal-paid-by-select"
          label="Paid By"
          aria-label="Paid By"
          options={memberOptions}
          value={paidBy}
          onChange={onPaidByChange}
          disabled={memberOptions.length === 0 || isReadOnly}
        />
      </div>
    </>
  );
}
