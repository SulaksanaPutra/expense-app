"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { HelpCircle } from "lucide-react";
import { AlertBanner } from "@/components/ui/alert-banner";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SegmentedControl } from "@/components/ui/segmented-control";
import type { SegmentedOptionProps } from "@/components/ui/segmented-control";
import type { SelectOptionProps } from "@/components/ui/select";
import { InfoNote } from "@/components/ui/info-note";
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

export interface SplitRulesFormColumnProps {
  idPrefix: string;
  group: ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  };
  activeMembers: ReturnType<
    typeof composeSplitGroupViewModel
  >["members"][number][];
  canEdit: boolean;
  saving: boolean;
  validationError: string | null;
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
  group,
  activeMembers,
  canEdit,
  saving,
  validationError,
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
    <div className="min-w-0 space-y-6">
      <div data-tour="split-rules-method" className="space-y-6">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-on-surface">
              Default Split Rules
            </h3>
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
          <p className="mt-0.5 text-xs text-outline">
            Applied automatically to new expenses logged in this group.
          </p>
        </div>

        <InfoNote tone="info" className="mb-4">
          Changes to default split rules apply to future expenses only and will
          not retroactively alter past balances.
        </InfoNote>

        {validationError && (
          <AlertBanner
            tone="error"
            title="Split rule validation error"
            description={validationError}
          />
        )}

        <div className="space-y-2">
          <span className="block text-xs font-semibold tracking-wide text-on-surface-variant">
            Split Calculation Method
          </span>
          <SegmentedControl
            id={`${idPrefix}-method`}
            variant="split-method"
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

        <div className="space-y-2.5">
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
                className="flex items-center justify-between gap-3 rounded-panel border border-outline-variant/60 bg-surface-container-low p-3"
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

          {(splitMethod === "PERCENTAGE" || splitMethod === "CUSTOM") && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-0.5 text-xs">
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
            <div className="flex items-center justify-between px-1 pt-0.5 text-xs">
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
        </div>
      </div>

      <SplitRulesPoliciesSection
        idPrefix={idPrefix}
        groupId={group.id}
        canEdit={canEdit}
        saving={saving}
        currency={currency}
        onCurrencyChange={onCurrencyChange}
        cycleResetOption={cycleResetOption}
        cycleResetOptions={cycleResetOptions}
        onCycleResetChange={onCycleResetChange}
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
