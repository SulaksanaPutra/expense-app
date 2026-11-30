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
import {
  Avatar,
  Badge,
  Card,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui";
import { cn } from "@/lib/cn";
import {
  getUserShareCents,
  type ExpenseLedgerRecord,
} from "@/lib/expenses/ledger";
import { formatMinorUnits } from "@/lib/money";
import type { ExpenseSplitMethod, SplitBreakdownItem } from "@/types/database";

function formatSplitLabel(
  method: ExpenseSplitMethod,
  splitBreakdown: readonly SplitBreakdownItem[],
  currentUserId: string,
): string {
  const count = splitBreakdown.length;
  if (method === "EQUAL") {
    if (count === 2) return "2-Way (50/50)";
    if (count > 0) {
      const pct = 100 / count;
      const pctStr = Number.isInteger(pct) ? String(pct) : pct.toFixed(1);
      return `${count}-Way Equal (${pctStr}%)`;
    }
    return "Equal Split";
  }
  if (method === "PERCENTAGE") {
    const userItem = splitBreakdown.find((b) => b.user_id === currentUserId);
    if (userItem?.percentage !== undefined) {
      return `${count}-Way Custom (${userItem.percentage}%)`;
    }
    return `${count}-Way Percentage`;
  }
  if (method === "SHARES") {
    const totalShares = splitBreakdown.reduce(
      (sum, item) => sum + (item.shares ?? 0),
      0,
    );
    const userShares = splitBreakdown.find(
      (b) => b.user_id === currentUserId,
    )?.shares;
    if (totalShares > 0 && userShares !== undefined) {
      return `${userShares}/${totalShares} Shares`;
    }
    return `${count}-Way Shares`;
  }
  return "Itemized Custom";
}

function formatDateParts(isoDate: string): { date: string; time: string } {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return { date: isoDate, time: "" };
  }
  return {
    date: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(parsed),
    time: new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: "UTC",
    }).format(parsed),
  };
}

export interface DashboardRecentTransactionsCardProps {
  recentExpenses: ExpenseLedgerRecord[];
  totalCycleExpensesCount: number;
  hasAnyGroups: boolean;
  cycleLabel: string;
  currentUserId: string;
  buildNavHref: (path: string) => string;
  onInspectExpense: (exp: ExpenseLedgerRecord) => void;
}

export function DashboardRecentTransactionsCard({
  recentExpenses,
  totalCycleExpensesCount,
  hasAnyGroups,
  cycleLabel,
  currentUserId,
  buildNavHref,
  onInspectExpense,
}: DashboardRecentTransactionsCardProps) {
  return (
    <Card
      variant="section"
      padding="md"
      data-testid="recent-shared-transactions-card"
      className="motion-page-reveal motion-stagger-2 flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-headline-md font-semibold tracking-tight text-ink">
            Recent Shared Transactions
          </h2>
          <p className="text-body-sm text-ink-muted-48 tabular-nums">
            Latest 5 expenses · Click a row for split details
          </p>
        </div>

        <Link
          href={buildNavHref("/expenses")}
          data-testid="view-all-expenses-link"
          className="inline-flex h-8 items-center gap-1 rounded-full px-3 text-body-sm font-medium whitespace-nowrap text-primary transition-colors hover:bg-surface-pearl"
        >
          <span className="tabular-nums">
            View all {totalCycleExpensesCount} in Expenses
          </span>
          <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      {/* Mobile Card List (< md) */}
      <div
        data-testid="dashboard-tx-mobile-list"
        className="flex flex-col gap-2.5 md:hidden"
      >
        {recentExpenses.length === 0 ? (
          <div className="rounded-panel border border-hairline bg-surface-pearl px-4 py-8 text-center">
            <p className="text-sm font-semibold text-on-surface">
              No shared transactions in this period
            </p>
            <p className="mt-1 text-body-sm text-outline">
              {!hasAnyGroups
                ? "Create a split group first, then use + Add Expense to log shared bills."
                : `No expenses logged for ${cycleLabel}. Use + Add Expense to record your first split.`}
            </p>
          </div>
        ) : (
          recentExpenses.map((exp) => {
            const dateParts = formatDateParts(exp.expenseDate);
            const myShareCents = getUserShareCents(exp, currentUserId);
            const isUserPayer = exp.paidBy === currentUserId;
            const netDeltaCents = isUserPayer
              ? exp.amountCents - myShareCents
              : -myShareCents;
            const isSettled = exp.isSettledForUser || exp.isLocked;

            return (
              <button
                key={exp.id}
                type="button"
                data-testid={`dashboard-tx-mobile-card-${exp.id}`}
                onClick={() => onInspectExpense(exp)}
                className="flex w-full items-center justify-between gap-3 rounded-panel border border-hairline bg-canvas-parchment p-3.5 text-left transition-colors hover:border-outline-variant focus-visible:outline-2 focus-visible:outline-primary-focus"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate text-body-sm font-semibold text-ink">
                      {exp.description}
                    </span>
                    {exp.adjustmentForExpenseId && (
                      <Badge tone="warning" size="sm" className="shrink-0">
                        Adjustment
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-xs text-ink-muted-48">
                    {exp.groupName} · {dateParts.date}
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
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
                  <Badge
                    tone={isSettled ? "success" : "warning"}
                    size="sm"
                  >
                    {isSettled ? "Settled" : "Pending"}
                  </Badge>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Desktop Table (>= md) */}
      <div className="hidden md:block">
        <Table aria-label="Recent Shared Transactions">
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
            {recentExpenses.length === 0 ? (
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
                const isSettled = exp.isSettledForUser || exp.isLocked;

                return (
                  <TableRow
                    key={exp.id}
                    data-testid={`dashboard-tx-row-${exp.id}`}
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
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-body-sm font-semibold text-ink">
                            {exp.description}
                          </span>
                          {exp.adjustmentForExpenseId && (
                            <Badge tone="warning" size="sm">
                              Adjustment
                            </Badge>
                          )}
                        </div>
                        <span className="truncate text-label-sm font-medium text-ink-muted-48">
                          {exp.groupName}
                        </span>
                      </div>
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-2">
                      {(() => {
                        const lower = exp.category.trim().toLowerCase();
                        const { Icon, iconColor } = lower.includes("grocer") || lower.includes("food")
                          ? { Icon: ShoppingBag, iconColor: "text-emerald-600" }
                          : lower.includes("rent")
                            ? { Icon: Home, iconColor: "text-teal-600" }
                            : lower.includes("utilit") || lower.includes("hous")
                              ? { Icon: Zap, iconColor: "text-primary" }
                              : lower.includes("dining") || lower.includes("restaurant") || lower.includes("coffee")
                                ? { Icon: Utensils, iconColor: "text-amber-600" }
                                : lower.includes("travel") || lower.includes("fuel") || lower.includes("trip")
                                  ? { Icon: Plane, iconColor: "text-violet-600" }
                                  : { Icon: Tag, iconColor: "text-outline" };
                        return (
                          <Badge
                            tone="neutral"
                            size="sm"
                            className="bg-surface-pearl text-on-surface-variant"
                          >
                            <Icon className={`h-3 w-3 shrink-0 ${iconColor}`} aria-hidden={true} />
                            <span>{exp.category}</span>
                          </Badge>
                        );
                      })()}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-2">
                      <div className="inline-flex items-center gap-2">
                        <Avatar name={exp.payerName} size="sm" />
                        <span
                          title={isUserPayer ? "You" : exp.payerName}
                          className="max-w-24 truncate text-xs font-medium text-ink-muted-80"
                        >
                          {isUserPayer ? "You" : exp.payerName}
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
                        tone={isSettled ? "success" : "warning"}
                        size="sm"
                      >
                        {isSettled ? "Settled" : "Pending"}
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
