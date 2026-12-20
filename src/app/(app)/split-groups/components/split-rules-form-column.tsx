"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { HelpCircle } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import type { SelectOptionProps } from "@/components/ui/select";
import { CreateGroupCategoryPicker } from "@/components/shared/create-group-category-picker";
import { cn } from "@/utils/cn";
import { SplitRulesPoliciesSection } from "@/app/(app)/split-groups/components/split-rules-policies-section";

const SPLIT_METHOD_OPTIONS: Array<
  SegmentedOptionProps<GroupResource["splitMode"]>
> = [
  { value: "EQUAL", label: "Equal" },
  { value: "PERCENTAGE", label: "Percentage" },
  { value: "CUSTOM", label: "Exact" },
  { value: "SHARES", label: "Shares" },
];

const CURRENCY_OPTIONS: SelectOptionProps[] = [
  { value: "USD", label: "USD ($) — US Dollar" },
  { value: "EUR", label: "EUR (€) — Euro" },
  { value: "GBP", label: "GBP (£) — British Pound" },
  { value: "CAD", label: "CAD ($) — Canadian Dollar" },
  { value: "AUD", label: "AUD ($) — Australian Dollar" },
  { value: "JPY", label: "JPY (¥) — Japanese Yen" },
  { value: "IDR", label: "IDR (Rp) — Indonesian Rupiah" },
];

export interface SplitRulesFormColumnProps {
  idPrefix: string;
  activeMembers: ReturnType<
    typeof composeSplitGroupViewModel
  >["members"][number][];
  canEdit: boolean;
  validationError: string | null;
  groupName: string;
  onGroupNameChange: (value: string) => void;
  category: GroupResource["category"];
  onCategoryChange: (value: GroupResource["category"]) => void;
  splitMethod: GroupResource["splitMode"];
  onSplitMethodChange: (mode: GroupResource["splitMode"]) => void;
  equalShareMap: Map<string, number>;
  percentagesByUser: Record<string, string>;
  onPercentageChange: (userId: string, value: string) => void;
  sharesByUser: Record<string, string>;
  onSharesChange: (userId: string, value: string) => void;
  totalPercentage: number;
  isPctBalanced: boolean;
  totalShareUnits: number;
  isSharesValid: boolean;
  onDistributeEqually: () => void;
  currency: string;
  onCurrencyChange: (value: string) => void;
  cycleResetOption: string;
  cycleResetOptions: SelectOptionProps[];
  onCycleResetChange: (value: string) => void;
  allowAnyMemberAddExpense: boolean;
  onAllowAnyMemberAddExpenseChange: (value: boolean) => void;
  requireReceiptOver100: boolean;
  onRequireReceiptOver100Change: (value: boolean) => void;
  sendCycleCloseReminders: boolean;
  onSendCycleCloseRemindersChange: (value: boolean) => void;
  onReplayTour: () => void;
}

export function SplitRulesFormColumn({
  idPrefix,
  activeMembers,
  canEdit,
  validationError,
  groupName,
  onGroupNameChange,
  category,
  onCategoryChange,
  splitMethod,
  onSplitMethodChange,
  equalShareMap,
  percentagesByUser,
  onPercentageChange,
  sharesByUser,
  onSharesChange,
  totalPercentage,
  isPctBalanced,
  totalShareUnits,
  isSharesValid,
  onDistributeEqually,
  currency,
  onCurrencyChange,
  cycleResetOption,
  cycleResetOptions,
  onCycleResetChange,
  allowAnyMemberAddExpense,
  onAllowAnyMemberAddExpenseChange,
  requireReceiptOver100,
  onRequireReceiptOver100Change,
  sendCycleCloseReminders,
  onSendCycleCloseRemindersChange,
  onReplayTour,
}: SplitRulesFormColumnProps) {
  return (
    <div className="flex min-w-0 flex-col gap-6">
      {validationError && (
        <AlertBanner
          tone="error"
          title="Split rule validation error"
          description={validationError}
        />
      )}

      <Card
        variant="section"
        padding="md"
        data-helper-inspect="group-details-card"
        className="space-y-4"
      >
        <div>
          <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
            Group Details
          </h3>
          <p className="mt-0.5 truncate text-xs text-outline">
            Update your group name and category.
          </p>
        </div>

        <Input
          id={`${idPrefix}-group-name`}
          label="Group Name"
          value={groupName}
          onChange={(ev) => onGroupNameChange(ev.target.value)}
          disabled={!canEdit}
          maxLength={60}
          placeholder="e.g. Apartment 4B Shared"
        />

        <CreateGroupCategoryPicker
          idPrefix={`${idPrefix}-category`}
          value={category}
          onChange={onCategoryChange}
          disabled={!canEdit}
        />
      </Card>

      <Card
        variant="section"
        padding="md"
        data-tour="split-rules-method"
        data-helper-inspect="group-split-rules-card"
        className="space-y-5"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="font-display text-headline-md font-semibold tracking-tight text-on-surface">
              Default Split Rules
            </h3>
            <p className="mt-0.5 truncate text-xs text-outline">
              Set how new expenses split, currency, and billing cycle.
            </p>
          </div>
          <Button
            id={`${idPrefix}-guide-replay`}
            type="button"
            variant="icon-circle"
            size="sm"
            data-testid="split-rules-guide-replay"
            aria-label="Replay split rules guide"
            title="Replay split rules guide"
            onClick={onReplayTour}
            className="h-7 w-7 shrink-0 text-outline hover:border-primary/40 hover:text-primary"
          >
            <HelpCircle
              className="h-3.5 w-3.5"
              strokeWidth={1.75}
              aria-hidden="true"
            />
          </Button>
        </div>

        <div className="space-y-2">
          <span className="block text-xs font-semibold tracking-wide text-on-surface-variant">
            Split Calculation Method
          </span>
          <SegmentedControl
            id={`${idPrefix}-method`}
            variant="split-method"
            size="sm"
            role="radiogroup"
            ariaLabel="Split calculation method"
            fullWidth
            options={SPLIT_METHOD_OPTIONS.map((opt) => ({
              ...opt,
              disabled: !canEdit,
            }))}
            value={splitMethod}
            onChange={(next) => {
              if (!canEdit) return;
              onSplitMethodChange(next);
            }}
          />
        </div>

        <div className="divide-y divide-divider-soft">
          {activeMembers.map((member) => {
            const equalPct = equalShareMap.get(member.userId) ?? 0;
            const unitsNum = Number.parseFloat(
              sharesByUser[member.userId] ?? "0",
            );
            const sharePctPreview =
              totalShareUnits > 0 && Number.isFinite(unitsNum) && unitsNum >= 0
                ? ((unitsNum / totalShareUnits) * 100).toFixed(1)
                : "0.0";

            return (
              <div
                key={member.userId}
                className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar
                    name={member.user.fullName}
                    src={member.user.avatarUrl}
                    size="md"
                    className="shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-body-sm font-semibold text-on-surface">
                      {member.user.fullName}
                      {member.isCurrentUser ? " (You)" : ""}
                    </div>
                    <div className="truncate text-label-sm text-outline">
                      {member.role === "ADMIN" ? "Owner" : "Member"}
                    </div>
                  </div>
                </div>

                {splitMethod === "EQUAL" && (
                  <span className="pr-1 text-body-sm font-semibold text-on-surface tabular-nums">
                    {equalPct.toFixed(1)}%
                  </span>
                )}

                {(splitMethod === "PERCENTAGE" || splitMethod === "CUSTOM") && (
                  <div className="w-28 shrink-0">
                    <Input
                      id={`${idPrefix}-pct-${member.userId}`}
                      type="number"
                      step="0.01"
                      min="0"
                      max="100"
                      aria-label={`${member.user.fullName} split percentage`}
                      disabled={!canEdit}
                      value={percentagesByUser[member.userId] ?? "0"}
                      onChange={(ev) =>
                        onPercentageChange(member.userId, ev.target.value)
                      }
                      suffix="%"
                      className="h-9 text-right text-body-sm tabular-nums"
                    />
                  </div>
                )}

                {splitMethod === "SHARES" && (
                  <div className="flex items-center gap-2">
                    <span className="text-label-sm text-outline tabular-nums">
                      {sharePctPreview}%
                    </span>
                    <div className="w-28 shrink-0">
                      <Input
                        id={`${idPrefix}-shares-${member.userId}`}
                        type="number"
                        step="1"
                        min="1"
                        aria-label={`${member.user.fullName} split shares`}
                        disabled={!canEdit}
                        value={sharesByUser[member.userId] ?? "1"}
                        onChange={(ev) =>
                          onSharesChange(member.userId, ev.target.value)
                        }
                        suffix="x"
                        className="h-9 text-right text-body-sm tabular-nums"
                      />
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {(splitMethod === "PERCENTAGE" || splitMethod === "CUSTOM") && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span
              className={cn(
                "font-semibold tabular-nums",
                isPctBalanced ? "text-emerald-700" : "text-danger",
              )}
            >
              Total allocation: {totalPercentage.toFixed(2)}%{" "}
              {isPctBalanced ? "(Balanced)" : "(Must equal 100%)"}
            </span>
            {canEdit && (
              <Button
                id={`${idPrefix}-distribute-equally`}
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDistributeEqually}
                className="h-7 px-2 text-label-sm text-primary"
              >
                Distribute evenly
              </Button>
            )}
          </div>
        )}

        {splitMethod === "SHARES" && (
          <div className="flex items-center justify-between text-xs">
            <span
              className={cn(
                "font-semibold tabular-nums",
                isSharesValid ? "text-emerald-700" : "text-danger",
              )}
            >
              Total shares: {totalShareUnits.toFixed(2).replace(/\.00$/, "")}
              {!isSharesValid && " (Must be > 0)"}
            </span>
          </div>
        )}

        <div
          data-tour="split-rules-cycle"
          className="grid grid-cols-1 gap-x-4 gap-y-5 border-t border-divider-soft pt-4 sm:grid-cols-2"
        >
          <div className="min-w-0">
            <Select
              id={`${idPrefix}-currency`}
              label="Group Currency"
              aria-label="Group currency"
              options={CURRENCY_OPTIONS}
              value={currency}
              onChange={onCurrencyChange}
              disabled={!canEdit}
            />
          </div>
          <div className="min-w-0">
            <Select
              id={`${idPrefix}-cycle-reset`}
              label="Cycle Reset Day"
              aria-label="Cycle reset day"
              options={cycleResetOptions}
              value={cycleResetOption}
              onChange={onCycleResetChange}
              disabled={!canEdit}
            />
          </div>
        </div>
      </Card>

      <SplitRulesPoliciesSection
        idPrefix={idPrefix}
        canEdit={canEdit}
        currency={currency}
        allowAnyMemberAddExpense={allowAnyMemberAddExpense}
        onAllowAnyMemberAddExpenseChange={onAllowAnyMemberAddExpenseChange}
        requireReceiptOver100={requireReceiptOver100}
        onRequireReceiptOver100Change={onRequireReceiptOver100Change}
        sendCycleCloseReminders={sendCycleCloseReminders}
        onSendCycleCloseRemindersChange={onSendCycleCloseRemindersChange}
      />
    </div>
  );
}
