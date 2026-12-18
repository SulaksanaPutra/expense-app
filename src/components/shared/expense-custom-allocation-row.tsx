"use client";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { formatMinorUnits, getCurrencyMinorDigits } from "@/utils/money";
import type { ExpenseResource } from "@/dto/expenses";

export interface ExpenseCustomAllocationRowProps {
  member: {
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  };
  currentUserId?: string;
  isIncluded: boolean;
  isPayer: boolean;
  isReadOnly: boolean;
  isZeroMembers: boolean;
  isAllocationInvalid: boolean;
  hasSelectedGroup: boolean;
  splitMethod: ExpenseResource["splitMethod"];
  shareCents: number;
  sharePct: number;
  baseCurrency: string;
  baseCurrencySymbol: string;
  percentageValue: string;
  exactValue: string;
  shareValue: string;
  onToggleMember: (memberId: string) => void;
  onPercentageChange: (memberId: string, val: string) => void;
  onExactChange: (memberId: string, val: string) => void;
  onShareChange: (memberId: string, val: string) => void;
}

export function ExpenseCustomAllocationRow({
  member,
  currentUserId,
  isIncluded,
  isPayer,
  isReadOnly,
  isZeroMembers,
  isAllocationInvalid,
  hasSelectedGroup,
  splitMethod,
  shareCents,
  sharePct,
  baseCurrency,
  baseCurrencySymbol,
  percentageValue,
  exactValue,
  shareValue,
  onToggleMember,
  onPercentageChange,
  onExactChange,
  onShareChange,
}: ExpenseCustomAllocationRowProps) {
  const isFieldDisabled = !isIncluded || isReadOnly;

  return (
    <div
      data-testid={`split-member-row-${member.id}`}
      className={cn(
        "flex items-center justify-between gap-3 border-l-2 px-3 py-2.5 transition-colors",
        isIncluded
          ? "border-l-primary bg-primary/5"
          : "border-l-transparent bg-surface-container-low/60 opacity-65",
      )}
    >
      <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md focus-within:outline-2 focus-within:outline-primary-focus focus-within:outline-offset-2">
        <input
          id={`expense-modal-member-include-${member.id}`}
          type="checkbox"
          checked={isIncluded}
          disabled={isReadOnly}
          onChange={() => onToggleMember(member.id)}
          aria-label={`Include ${member.fullName} in split`}
          aria-invalid={isZeroMembers ? true : undefined}
          aria-describedby={hasSelectedGroup ? "split-balance-bar" : undefined}
          className="h-4 w-4 shrink-0 cursor-pointer rounded-sm border border-hairline accent-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed"
        />
        <Avatar
          name={member.fullName}
          src={member.avatarUrl}
          size="sm"
          className="h-7 w-7 shrink-0"
        />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span
              className={cn(
                "truncate text-xs font-semibold text-on-surface",
                !isIncluded && "line-through",
              )}
            >
              {member.fullName}
              {member.id === currentUserId && (
                <span className="font-normal text-outline"> (You)</span>
              )}
            </span>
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
          <span
            data-testid={`split-share-${member.id}`}
            className="mt-0.5 block text-label-sm font-medium text-outline tabular-nums"
          >
            {formatMinorUnits(shareCents, baseCurrency)} ({sharePct}%)
          </span>
        </span>
      </label>

      <div className="shrink-0">
        {splitMethod === "PERCENTAGE" && (
          <div className="flex h-8 w-24 items-center rounded-pill border border-hairline bg-surface-container-low px-2.5 focus-within:border-primary-focus focus-within:bg-canvas">
            <input
              id={`expense-modal-member-pct-${member.id}`}
              aria-label={`${member.fullName} percentage`}
              aria-invalid={isAllocationInvalid ? true : undefined}
              aria-describedby={
                hasSelectedGroup ? "split-balance-bar" : undefined
              }
              type="text"
              inputMode="decimal"
              disabled={isFieldDisabled}
              value={isIncluded ? percentageValue : "0"}
              onChange={(e) => onPercentageChange(member.id, e.target.value)}
              className="w-full min-w-0 bg-transparent text-right text-xs font-semibold text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed"
            />
            <span className="ml-1 text-label-sm text-outline">%</span>
          </div>
        )}

        {splitMethod === "EXACT" && (
          <div className="flex h-8 w-28 items-center rounded-pill border border-hairline bg-surface-container-low px-2.5 focus-within:border-primary-focus focus-within:bg-canvas">
            <span className="mr-1 text-label-sm text-outline">
              {baseCurrencySymbol}
            </span>
            <input
              id={`expense-modal-member-exact-${member.id}`}
              aria-label={`${member.fullName} exact amount`}
              aria-invalid={isAllocationInvalid ? true : undefined}
              aria-describedby={
                hasSelectedGroup ? "split-balance-bar" : undefined
              }
              type="text"
              inputMode="decimal"
              placeholder={
                getCurrencyMinorDigits(baseCurrency) === 0 ? "0" : "0.00"
              }
              disabled={isFieldDisabled}
              value={isIncluded ? exactValue : ""}
              onChange={(e) => onExactChange(member.id, e.target.value)}
              className="w-full min-w-0 bg-transparent text-right text-xs font-semibold text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed"
            />
          </div>
        )}

        {splitMethod === "SHARES" && (
          <div className="inline-flex h-9 items-center rounded-pill border border-hairline bg-surface-container-low p-0.5 focus-within:border-primary-focus focus-within:bg-canvas">
            <Button
              id={`expense-modal-member-shares-dec-${member.id}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Decrease ${member.fullName} shares`}
              disabled={isFieldDisabled}
              onClick={() => {
                const current = Number(shareValue) || 0;
                onShareChange(member.id, String(Math.max(0, current - 1)));
              }}
              className="h-8 w-8 rounded-full bg-canvas p-0 text-xs font-bold text-on-surface hover:bg-surface-container-high disabled:opacity-40"
            >
              −
            </Button>
            <input
              id={`expense-modal-member-shares-${member.id}`}
              aria-label={`${member.fullName} shares`}
              aria-invalid={isAllocationInvalid ? true : undefined}
              aria-describedby={
                hasSelectedGroup ? "split-balance-bar" : undefined
              }
              type="text"
              inputMode="decimal"
              disabled={isFieldDisabled}
              value={isIncluded ? shareValue : "0"}
              onChange={(e) => onShareChange(member.id, e.target.value)}
              className="w-9 bg-transparent text-center text-xs font-semibold text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed"
            />
            <Button
              id={`expense-modal-member-shares-inc-${member.id}`}
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Increase ${member.fullName} shares`}
              disabled={isFieldDisabled}
              onClick={() => {
                const current = Number(shareValue) || 0;
                onShareChange(member.id, String(current + 1));
              }}
              className="h-8 w-8 rounded-full bg-canvas p-0 text-xs font-bold text-on-surface hover:bg-surface-container-high disabled:opacity-40"
            >
              +
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
