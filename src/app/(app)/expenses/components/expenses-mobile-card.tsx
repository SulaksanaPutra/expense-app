"use client";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { ExpenseResource } from "@/dto/expenses";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import {
  formatMobileDate,
  getExpenseCategoryVisual,
} from "@/app/(app)/expenses/utils/expenses-category-visuals";
import { getUserShareCents } from "@/app/(app)/expenses/utils/expenses-rollup";

export interface ExpensesMobileCardProps {
  expense: ExpenseResource;
  groupName: string;
  currentUserId: string;
  isSettled: boolean;
  isHighlighted: boolean;
  onOpenDetails: (exp: ExpenseResource) => void;
}

export function ExpensesMobileCard({
  expense: exp,
  groupName,
  currentUserId,
  isSettled,
  isHighlighted,
  onOpenDetails,
}: ExpensesMobileCardProps) {
  const myShareCents = getUserShareCents(exp, currentUserId);
  const isUserPayer = exp.paidBy === currentUserId;
  const netOwedToUser = isUserPayer ? exp.amountCents - myShareCents : 0;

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

  const isActionNeeded =
    !exp.isLocked && !isSettled && !isUserPayer && myShareCents > 0;

  const { Icon: CategoryIcon, iconColor } = getExpenseCategoryVisual(
    exp.category,
  );

  return (
    <article
      data-testid={`expense-mobile-card-${exp.id}`}
      className={cn(
        "scroll-mt-20 p-3.5 md:rounded-card md:border md:border-hairline",
        isHighlighted && "motion-row-highlight",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Avatar
            name={exp.payer.fullName}
            userId={exp.paidBy}
            src={exp.payer.avatarUrl}
            size="sm"
          />
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink">
              {exp.description}
            </p>
            <p className="truncate text-label-sm font-normal text-on-surface-variant">
              {groupName} · {formatMobileDate(exp.expenseDate)}
            </p>
          </div>
        </div>
        <div className="shrink-0 text-right tabular-nums">
          <p className={cn("text-xs font-semibold", shareColorClass)}>
            {shareDisplay}
          </p>
          <p className="text-label-sm font-normal text-on-surface-variant">
            Total {formatMinorUnits(exp.amountCents, exp.currency)}
          </p>
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge
            tone="neutral"
            size="sm"
            className="bg-surface-pearl text-on-surface-variant"
          >
            <CategoryIcon
              className={cn("h-3 w-3 shrink-0", iconColor)}
              aria-hidden={true}
            />
            <span>{exp.category}</span>
          </Badge>
          {exp.isLocked ? (
            <Badge tone="neutral" size="sm">
              Locked
            </Badge>
          ) : isSettled ? (
            <Badge tone="success" size="sm">
              Settled
            </Badge>
          ) : isActionNeeded ? (
            <Badge tone="danger" size="sm">
              Action
            </Badge>
          ) : (
            <Badge tone="warning" size="sm">
              Pending
            </Badge>
          )}
        </div>

        <Button
          id={`expenses-mobile-details-btn-${exp.id}`}
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Details for ${exp.description}`}
          onClick={() => onOpenDetails(exp)}
          className="min-h-11 shrink-0 px-2.5 py-2 text-label-sm font-semibold text-primary hover:bg-transparent hover:text-primary-focus"
        >
          Details <span aria-hidden="true">›</span>
        </Button>
      </div>
    </article>
  );
}
