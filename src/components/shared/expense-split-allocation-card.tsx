"use client";

import * as React from "react";
import { AlertTriangle, Calculator, CheckCircle2 } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { TabPanel } from "@/components/ui/segmented-control";
import type { ExpenseResource, ExpenseSplitItemResource } from "@/dto/expenses";
import type { ShellMembershipResource } from "@/dto/shell";
import type { GroupResource } from "@/dto/groups";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import { ExpenseCustomAllocationRow } from "./expense-custom-allocation-row";
import { ExpenseTaxTipHelper } from "./expense-tax-tip-helper";

export interface ExpenseSplitAllocationCardProps {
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
  groupMembers: ReadonlyArray<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>;
  isLoadingMembers?: boolean;
  selectedMemberIds: readonly string[];
  includedSet: ReadonlySet<string>;
  currentUserId?: string;
  paidBy: string;
  splitMethod: ExpenseResource["splitMethod"];
  baseCurrency: string;
  baseCurrencySymbol: string;
  effectiveBaseAmountCents: number | null;
  isAmountValid: boolean;
  isAdjustmentMode: boolean;
  isReadOnly: boolean;
  splitEvaluation: {
    ok: boolean;
    breakdown: ExpenseSplitItemResource[];
    assignedCents: number;
    totalBps: number;
    totalShares: number;
    errorMessage: string | null;
  };
  breakdownByUser: ReadonlyMap<string, ExpenseSplitItemResource>;
  percentageInputs: Record<string, string>;
  exactInputs: Record<string, string>;
  shareInputs: Record<string, string>;
  taxTipOpen: boolean;
  taxInput: string;
  taxMode: "percent" | "amount";
  tipInput: string;
  tipMode: "percent" | "amount";
  onToggleMember: (memberId: string) => void;
  onDistributeEvenly: () => void;
  onToggleTaxTip: () => void;
  onTaxInputChange: (val: string) => void;
  onToggleTaxMode: () => void;
  onTipInputChange: (val: string) => void;
  onToggleTipMode: () => void;
  onTaxTipApplied: (
    nextExact: Record<string, string>,
    newTotalFormatted: string,
  ) => void;
  onTaxTipError: (message: string) => void;
  onPercentageChange: (memberId: string, val: string) => void;
  onExactChange: (memberId: string, val: string) => void;
  onShareChange: (memberId: string, val: string) => void;
}

export function ExpenseSplitAllocationCard({
  selectedGroup,
  groupMembers,
  isLoadingMembers = false,
  selectedMemberIds,
  includedSet,
  currentUserId,
  paidBy,
  splitMethod,
  baseCurrency,
  baseCurrencySymbol,
  effectiveBaseAmountCents,
  isAmountValid,
  isAdjustmentMode,
  isReadOnly,
  splitEvaluation,
  breakdownByUser,
  percentageInputs,
  exactInputs,
  shareInputs,
  taxTipOpen,
  taxInput,
  taxMode,
  tipInput,
  tipMode,
  onToggleMember,
  onDistributeEvenly,
  onToggleTaxTip,
  onTaxInputChange,
  onToggleTaxMode,
  onTipInputChange,
  onToggleTipMode,
  onTaxTipApplied,
  onTaxTipError,
  onPercentageChange,
  onExactChange,
  onShareChange,
}: ExpenseSplitAllocationCardProps) {
  const remainingCents =
    effectiveBaseAmountCents !== null
      ? effectiveBaseAmountCents - splitEvaluation.assignedCents
      : 0;
  const isMembersLoading = Boolean(
    selectedGroup && groupMembers.length === 0 && isLoadingMembers,
  );
  const isZeroMembers = selectedMemberIds.length === 0;
  const isSplitError =
    !isMembersLoading && (isZeroMembers || (isAmountValid && !splitEvaluation.ok));

  return (
    <div data-modal-tour="allocation">
      <TabPanel
        id={`expense-modal-split-panel-${splitMethod}`}
        tabId={`expense-modal-split-method-tab-${splitMethod}`}
        active
      >
        <Card variant="sub-card" padding="sm" className="flex flex-col gap-3">
          {groupMembers.length === 0 ? (
            <EmptyState
              title={
                isMembersLoading
                  ? "Loading group members..."
                  : selectedGroup
                    ? "No active members"
                    : "Select a split group"
              }
              description={
                isMembersLoading
                  ? "Fetching active members for this split group."
                  : selectedGroup
                    ? "No active members in this group."
                    : "Choose a split group above to configure member shares."
              }
              className="py-2"
            />
          ) : splitMethod === "EQUAL" ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  {selectedMemberIds.length} of {groupMembers.length} members
                  included
                </span>
              </div>

              <div className="flex flex-wrap gap-2">
                {groupMembers.map((member) => {
                  const isIncluded = includedSet.has(member.id);
                  const isPayer = member.id === paidBy;
                  const item = breakdownByUser.get(member.id);
                  const shareCents = isIncluded ? (item?.shareCents ?? 0) : 0;
                  const sharePct = isIncluded ? (item?.percentage ?? 0) : 0;

                  return (
                    <label
                      key={member.id}
                      data-testid={`split-member-row-${member.id}`}
                      className={cn(
                        "flex min-h-11 w-full flex-col gap-1.5 rounded-card border px-3 py-2.5 text-xs font-medium motion-transition-interactive motion-press select-none focus-within:outline-2 focus-within:outline-primary-focus focus-within:outline-offset-2 sm:inline-flex sm:min-h-0 sm:w-auto sm:flex-row sm:items-center sm:gap-2 sm:rounded-pill sm:py-1.5 sm:pr-3 sm:pl-2.5",
                        isReadOnly ? "cursor-not-allowed" : "cursor-pointer",
                        isIncluded
                          ? "motion-pill-pop border-primary/50 bg-primary/5 text-on-surface shadow-2xs ring-1 ring-primary/20"
                          : "border-hairline bg-surface-container-low/60 text-on-surface-variant opacity-75",
                      )}
                    >
                      <span className="flex min-w-0 items-center justify-between gap-2 sm:contents">
                        <span className="flex min-w-0 items-center gap-2 sm:contents">
                          <input
                            id={`expense-modal-member-include-${member.id}`}
                            type="checkbox"
                            checked={isIncluded}
                            disabled={isReadOnly}
                            onChange={() => onToggleMember(member.id)}
                            aria-label={`Include ${member.fullName} in split`}
                            aria-invalid={isZeroMembers ? true : undefined}
                            aria-describedby={
                              selectedGroup ? "split-balance-bar" : undefined
                            }
                            className="h-4 w-4 shrink-0 cursor-pointer rounded-sm border border-hairline accent-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed"
                          />
                          <Avatar
                            name={member.fullName}
                            src={member.avatarUrl}
                            size="sm"
                            className="h-6 w-6 shrink-0 text-label-sm"
                          />
                          <span
                            className={cn(
                              "min-w-0 truncate sm:max-w-35",
                              !isIncluded && "line-through",
                            )}
                          >
                            {member.fullName}
                            {member.id === currentUserId && (
                              <span className="font-normal text-on-surface-variant">
                                {" "}
                                (You)
                              </span>
                            )}
                          </span>
                        </span>
                        <span
                          data-testid={`split-share-${member.id}`}
                          className="shrink-0 text-label-sm font-semibold text-on-surface tabular-nums sm:order-last"
                        >
                          {formatMinorUnits(shareCents, baseCurrency)}{" "}
                          <span className="font-normal text-on-surface-variant">
                            ({sharePct}%)
                          </span>
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5 pl-6 sm:contents sm:pl-0">
                        {isPayer && (
                          <Badge tone="info" size="sm" className="shrink-0">
                            Payer
                          </Badge>
                        )}
                        <Badge
                          tone={isIncluded ? "success" : "neutral"}
                          size="sm"
                          className="shrink-0"
                        >
                          {isIncluded ? "Included" : "Excluded"}
                        </Badge>
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-label-sm font-semibold uppercase tracking-wider text-ink-muted-48">
                  Custom Allocation · {selectedMemberIds.length} of{" "}
                  {groupMembers.length} members included
                </span>
                {splitMethod === "PERCENTAGE" &&
                  selectedMemberIds.length > 0 && (
                    <Button
                      id="expense-modal-distribute-evenly-btn"
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isReadOnly}
                      onClick={onDistributeEvenly}
                      className="min-h-11 px-2.5 text-label-sm font-semibold text-primary sm:min-h-8"
                    >
                      Distribute evenly
                    </Button>
                  )}
                {splitMethod === "EXACT" &&
                  selectedMemberIds.length > 0 &&
                  !isAdjustmentMode && (
                    <Button
                      id="expense-modal-tax-tip-toggle-btn"
                      type="button"
                      variant={taxTipOpen ? "primary" : "secondary"}
                      size="sm"
                      disabled={isReadOnly}
                      leftIcon={
                        <Calculator className="h-3 w-3" aria-hidden="true" />
                      }
                      onClick={onToggleTaxTip}
                      className="min-h-11 px-2.5 text-label-sm font-semibold sm:min-h-8"
                    >
                      Tax &amp; tip helper
                    </Button>
                  )}
              </div>

              {splitMethod === "EXACT" &&
                taxTipOpen &&
                selectedMemberIds.length > 0 &&
                !isAdjustmentMode && (
                  <ExpenseTaxTipHelper
                    selectedMemberIds={selectedMemberIds}
                    exactInputs={exactInputs}
                    baseCurrency={baseCurrency}
                    baseCurrencySymbol={baseCurrencySymbol}
                    taxInput={taxInput}
                    taxMode={taxMode}
                    tipInput={tipInput}
                    tipMode={tipMode}
                    onTaxInputChange={onTaxInputChange}
                    onToggleTaxMode={onToggleTaxMode}
                    onTipInputChange={onTipInputChange}
                    onToggleTipMode={onToggleTipMode}
                    onApplied={onTaxTipApplied}
                    onError={onTaxTipError}
                  />
                )}

              <div className="divide-y divide-divider-soft overflow-hidden rounded-panel border border-hairline bg-canvas">
                {groupMembers.map((member) => {
                  const isIncluded = includedSet.has(member.id);
                  const item = breakdownByUser.get(member.id);
                  return (
                    <ExpenseCustomAllocationRow
                      key={member.id}
                      member={member}
                      currentUserId={currentUserId}
                      isIncluded={isIncluded}
                      isPayer={member.id === paidBy}
                      isReadOnly={isReadOnly}
                      isZeroMembers={isZeroMembers}
                      isAllocationInvalid={
                        isAmountValid && !splitEvaluation.ok && isIncluded
                      }
                      hasSelectedGroup={Boolean(selectedGroup)}
                      splitMethod={splitMethod}
                      shareCents={isIncluded ? (item?.shareCents ?? 0) : 0}
                      sharePct={isIncluded ? (item?.percentage ?? 0) : 0}
                      baseCurrency={baseCurrency}
                      baseCurrencySymbol={baseCurrencySymbol}
                      percentageValue={percentageInputs[member.id] ?? "0"}
                      exactValue={exactInputs[member.id] ?? ""}
                      shareValue={shareInputs[member.id] ?? "1"}
                      onToggleMember={onToggleMember}
                      onPercentageChange={onPercentageChange}
                      onExactChange={onExactChange}
                      onShareChange={onShareChange}
                    />
                  );
                })}
              </div>
            </>
          )}

          {selectedGroup && (
            <div
              id="split-balance-bar"
              role={isSplitError ? "alert" : "status"}
              aria-live={isSplitError ? undefined : "polite"}
              data-testid="split-balance-bar"
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-pill border px-3.5 py-2 text-xs font-medium",
                splitEvaluation.ok && isAmountValid
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : isSplitError
                    ? "border-red-200 bg-red-50 text-danger"
                    : "border-hairline bg-canvas text-outline",
              )}
            >
              <span className="inline-flex items-center gap-1.5">
                {splitEvaluation.ok && isAmountValid ? (
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-emerald-600"
                    aria-hidden="true"
                  />
                ) : isSplitError ? (
                  <AlertTriangle
                    className="h-3.5 w-3.5 shrink-0 text-danger"
                    aria-hidden="true"
                  />
                ) : (
                  <span
                    className="h-2 w-2 shrink-0 rounded-full bg-outline/60"
                    aria-hidden="true"
                  />
                )}
                <span>
                  {isMembersLoading
                    ? "Loading active members..."
                    : isZeroMembers
                      ? (splitEvaluation.errorMessage ??
                        "Select at least one member to split this expense.")
                      : !isAmountValid
                        ? "Enter an amount above to calculate splits"
                        : splitEvaluation.ok
                          ? "Fully Balanced"
                          : splitEvaluation.errorMessage}
                </span>
              </span>
              {isAmountValid && !isZeroMembers && (
                <span className="font-semibold tabular-nums">
                  {splitMethod === "PERCENTAGE"
                    ? `${(splitEvaluation.totalBps / 100).toFixed(2)}% of 100.00%`
                    : splitMethod === "EXACT" && remainingCents < 0
                      ? `Over by ${formatMinorUnits(Math.abs(remainingCents), baseCurrency)}`
                      : splitMethod === "EXACT" && remainingCents > 0
                        ? `Remaining: ${formatMinorUnits(remainingCents, baseCurrency)}`
                        : `${formatMinorUnits(
                            splitEvaluation.ok
                              ? (effectiveBaseAmountCents ?? 0)
                              : splitEvaluation.assignedCents,
                            baseCurrency,
                          )} / ${formatMinorUnits(effectiveBaseAmountCents ?? 0, baseCurrency)}`}
                </span>
              )}
            </div>
          )}
        </Card>
      </TabPanel>
    </div>
  );
}
