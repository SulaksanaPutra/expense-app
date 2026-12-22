"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowRight,
  Home,
  Plane,
  ShoppingBag,
  Tag,
  Utensils,
  Zap,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  EmptyState,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableLoading,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { ExpenseResource } from "@/dto/expenses";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import { formatSplitLabel } from "@/utils/split-format";
import {
  formatDateParts,
} from "@/app/(app)/dashboard/utils/dashboard-formatters";
import { getUserShareCents } from "@/app/(app)/dashboard/utils/dashboard-rollup";

export interface DashboardRecentTransactionsCardProps {
  isDesktop?: boolean;
  isLoading?: boolean;
  recentExpenses: ExpenseResource[];
  groups?: ReadonlyArray<{ id: string; name: string }>;
  totalCycleExpensesCount: number;
  hasAnyGroups: boolean;
  cycleLabel: string;
  currentUserId: string;
  buildNavHref: (path: string) => string;
  onInspectExpense: (exp: ExpenseResource) => void;
}

function getCategoryIconMeta(category: string) {
  const lower = category.trim().toLowerCase();
  if (lower.includes("grocer") || lower.includes("food")) {
    return { Icon: ShoppingBag, iconColor: "text-emerald-600" };
  }
  if (lower.includes("rent")) {
    return { Icon: Home, iconColor: "text-teal-600" };
  }
  if (lower.includes("utilit") || lower.includes("hous")) {
    return { Icon: Zap, iconColor: "text-primary" };
  }
  if (
    lower.includes("dining") ||
    lower.includes("restaurant") ||
    lower.includes("coffee")
  ) {
    return { Icon: Utensils, iconColor: "text-amber-600" };
  }
  if (
    lower.includes("travel") ||
    lower.includes("fuel") ||
    lower.includes("trip")
  ) {
    return { Icon: Plane, iconColor: "text-violet-600" };
  }
  return { Icon: Tag, iconColor: "text-outline" };
}

export function DashboardRecentTransactionsCard({
  isDesktop = true,
  isLoading = false,
  recentExpenses,
  groups = [],
  totalCycleExpensesCount,
  hasAnyGroups,
  cycleLabel,
  currentUserId,
  buildNavHref,
  onInspectExpense,
}: DashboardRecentTransactionsCardProps) {
  const groupNameById = React.useMemo(
    () => new Map(groups.map((g) => [g.id, g.name])),
    [groups],
  );

  return (
    <Card
      variant="section"
      padding="md"
      data-testid="recent-shared-transactions-card"
      data-helper-inspect="dashboard-recent-transactions"
      className="motion-page-reveal motion-stagger-2 flex flex-col gap-2.5 bg-surface-container-lowest lg:gap-4 lg:bg-canvas"
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-headline-sm font-semibold tracking-tight text-ink lg:hidden">
            Recent Shared
          </h2>
          <h2 className="hidden text-headline-md font-semibold tracking-tight text-ink lg:block">
            Recent Shared Transactions
          </h2>
          <p className="hidden text-body-sm text-ink-muted-48 tabular-nums lg:block">
            Latest 5 expenses · Click a row for split details
          </p>
        </div>

        <Link
          id="dashboard-view-all-expenses-link"
          href={buildNavHref("/expenses")}
          data-testid="view-all-expenses-link"
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-1 text-xs font-semibold whitespace-nowrap text-primary transition-colors hover:bg-surface-pearl focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 lg:px-3 lg:text-body-sm lg:font-medium"
        >
          <span className="lg:hidden">View all</span>
          <span className="hidden tabular-nums lg:inline">
            View all {totalCycleExpensesCount} in Expenses
          </span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      <div
        data-testid="dashboard-tx-mobile-list"
        className="divide-y divide-divider-soft lg:hidden"
      >
        {isLoading ? (
          <div
            aria-busy="true"
            aria-label="Loading recent transactions..."
            className="divide-y divide-divider-soft"
          >
            {Array.from({ length: 5 }, (_, idx) => (
              <div
                key={`dashboard-tx-mobile-loading-${idx}`}
                aria-hidden={idx > 0 ? true : undefined}
                className="flex items-center justify-between gap-3 py-2.5"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="h-3.5 w-32 animate-pulse rounded-full bg-hairline/80" />
                  <div className="h-3 w-20 animate-pulse rounded-full bg-hairline/80" />
                </div>
                <div className="flex shrink-0 flex-col items-end space-y-1.5">
                  <div className="h-3.5 w-14 animate-pulse rounded-full bg-hairline/80" />
                  <div className="h-3 w-12 animate-pulse rounded-full bg-hairline/80" />
                </div>
              </div>
            ))}
          </div>
        ) : recentExpenses.length === 0 ? (
          <EmptyState
            title="No shared transactions in this period"
            description={
              !hasAnyGroups
                ? "Create a split group first, then use + Add Expense to log shared bills."
                : `No expenses logged for ${cycleLabel}. Use + Add Expense to record your first split.`
            }
            className="max-w-none rounded-panel border border-hairline bg-surface-pearl px-4 py-6"
          />
        ) : (
          recentExpenses.map((exp) => {
            const dateParts = formatDateParts(exp.expenseDate);
            const myShareCents = getUserShareCents(exp, currentUserId);
            const isUserPayer = exp.paidBy === currentUserId;
            const netDeltaCents = isUserPayer
              ? exp.amountCents - myShareCents
              : -myShareCents;

            return (
              <Button
                key={exp.id}
                id={`dashboard-tx-mobile-btn-${exp.id}`}
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`Inspect ${exp.description}`}
                data-testid={
                  !isDesktop ? `dashboard-tx-row-${exp.id}` : undefined
                }
                onClick={() => onInspectExpense(exp)}
                className="flex h-auto w-full items-center justify-between gap-3 rounded-none px-0 py-2.5 text-left font-normal hover:bg-surface-pearl"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-xs font-semibold text-ink">
                      {exp.description}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-label-sm font-normal text-ink-muted-48">
                    {exp.category} · {dateParts.shortDate}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5 tabular-nums">
                  <span
                    className={cn(
                      "text-xs font-semibold tabular-nums",
                      netDeltaCents > 0
                        ? "text-emerald-800"
                        : netDeltaCents < 0
                          ? "text-danger"
                          : "text-ink-muted-48",
                    )}
                  >
                    {formatMinorUnits(netDeltaCents, exp.currency, {
                      showPlus: true,
                    })}
                  </span>
                  <span className="text-label-sm font-normal text-ink-muted-48 tabular-nums">
                    {formatMinorUnits(exp.amountCents, exp.currency)}
                  </span>
                </div>
              </Button>
            );
          })
        )}
      </div>

      <div className="hidden lg:block">
        <Table aria-label="Recent Shared Transactions">
          <caption className="sr-only">
            Recent shared transactions for {cycleLabel}
          </caption>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-3.5 pr-2">DATE</TableHead>
              <TableHead className="px-2">MERCHANT &amp; GROUP</TableHead>
              <TableHead className="px-2">CATEGORY</TableHead>
              <TableHead className="px-2">PAID BY</TableHead>
              <TableHead className="px-2">SPLIT</TableHead>
              <TableHead className="px-2 text-right">NET IMPACT</TableHead>
              <TableHead className="pl-2 pr-3.5 text-center">STATUS</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableLoading
                colSpan={7}
                rows={5}
                label="Loading recent transactions..."
                columns={[
                  { widthClass: "w-16" },
                  { widthClass: "w-32" },
                  { widthClass: "w-20" },
                  { widthClass: "w-24" },
                  { widthClass: "w-16" },
                  { align: "right", widthClass: "w-16" },
                  { align: "center", widthClass: "w-16" },
                ]}
              />
            ) : recentExpenses.length === 0 ? (
              <TableEmpty
                colSpan={7}
                title="No shared transactions in this period"
                description={
                  !hasAnyGroups
                    ? "Create a split group first, then use + Add Expense to log shared bills."
                    : `No expenses logged for ${cycleLabel}. Use + Add Expense to record your first split.`
                }
              />
            ) : (
              recentExpenses.map((exp) => {
                const dateParts = formatDateParts(exp.expenseDate);
                const myShareCents = getUserShareCents(exp, currentUserId);
                const isUserPayer = exp.paidBy === currentUserId;
                const netDeltaCents = isUserPayer
                  ? exp.amountCents - myShareCents
                  : -myShareCents;
                const { Icon, iconColor } = getCategoryIconMeta(exp.category);
                const payerFullName = exp.payer.fullName;
                const groupName = groupNameById.get(exp.groupId) ?? "Group";

                return (
                  <TableRow
                    key={exp.id}
                    aria-label={`Inspect ${exp.description}`}
                    data-helper-inspect="dashboard-recent-transaction-row"
                    data-testid={
                      isDesktop ? `dashboard-tx-row-${exp.id}` : undefined
                    }
                    onClick={() => onInspectExpense(exp)}
                  >
                    <TableCell className="whitespace-nowrap pl-3.5 pr-2 text-xs text-ink-muted-48 tabular-nums">
                      <span>{dateParts.date}</span>
                      {dateParts.time && (
                        <span className="ml-1.5 text-ink-muted-48">
                          {dateParts.time}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="min-w-28 max-w-36 px-2">
                      <div className="flex min-w-0 flex-col">
                        <span className="truncate text-body-sm font-semibold text-ink">
                          {exp.description}
                        </span>
                        <span className="truncate text-label-sm font-medium text-ink-muted-48">
                          {groupName}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-2">
                      <Badge
                        tone="neutral"
                        size="sm"
                        className="bg-surface-pearl text-on-surface-variant"
                      >
                        <Icon
                          className={`h-3 w-3 shrink-0 ${iconColor}`}
                          aria-hidden={true}
                        />
                        <span>{exp.category}</span>
                      </Badge>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-2">
                      <div className="inline-flex items-center gap-2">
                        <Avatar name={payerFullName} size="sm" />
                        <span
                          title={isUserPayer ? "You" : payerFullName}
                          className="max-w-40 truncate text-xs font-medium text-ink-muted-80"
                        >
                          {isUserPayer ? "You" : payerFullName}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="max-w-28 truncate whitespace-nowrap px-2 text-xs text-ink-muted-80 tabular-nums">
                      {formatSplitLabel(
                        exp.splitMethod,
                        exp.splitBreakdown,
                        currentUserId,
                      )}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-2 text-right">
                      <span
                        className={cn(
                          "text-body-sm font-semibold tabular-nums",
                          netDeltaCents > 0
                            ? "text-emerald-800"
                            : netDeltaCents < 0
                              ? "text-danger"
                              : "text-ink-muted-48",
                        )}
                      >
                        {formatMinorUnits(netDeltaCents, exp.currency, {
                          showPlus: true,
                        })}
                      </span>
                    </TableCell>
                    <TableCell className="whitespace-nowrap pl-2 pr-3.5 text-center">
                      <Badge
                        tone={exp.isLocked ? "neutral" : "warning"}
                        size="sm"
                      >
                        {exp.isLocked ? "Locked" : "Pending"}
                      </Badge>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>
    </Card>
  );
}
