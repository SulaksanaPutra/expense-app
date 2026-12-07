import { parseCycleParam } from "@/utils/cycles";
import type { SplitBreakdownItem } from "@/types/database";

const ISO_DATE_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split("-").map((part) => Number.parseInt(part, 10));
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function getBillingCycleWindow(
  cycleSlug: string,
  anchorDay = 1,
): { startMs: number; endMs: number } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endMs = Date.UTC(year, monthIdx + 1, clampedAnchor, 0, 0, 0, 0);
  return { startMs, endMs };
}

export interface LedgerExpenseInput {
  group_id: string;
  paid_by: string;
  amount_cents: number;
  expense_date: string;
  split_breakdown: SplitBreakdownItem[];
  deleted_at: string | null;
}

export interface LedgerSettlementInput {
  group_id: string;
  payer_id: string;
  recipient_id: string;
  amount_cents: number;
  status?: "PENDING_CONFIRMATION" | "CONFIRMED" | string | null;
}

export function computeGroupLedgerMetrics(params: {
  expenses: LedgerExpenseInput[];
  settlements: LedgerSettlementInput[];
  memberIds: string[];
  currentUserId: string;
  cycleSlug: string;
  anchorDay: number;
}): {
  cycleTurnoverCents: number;
  cycleTransactionCount: number;
  totalSettledCents: number;
  paidThisPeriodByUser: Map<string, number>;
  shareThisPeriodByUser: Map<string, number>;
  netBalanceByUser: Map<string, number>;
  userNetLedgerCents: number;
  isFullySettled: boolean;
} {
  const {
    expenses,
    settlements,
    memberIds,
    currentUserId,
    cycleSlug,
    anchorDay,
  } = params;

  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  const paidThisPeriodByUser = new Map<string, number>();
  const shareThisPeriodByUser = new Map<string, number>();
  const netBalanceByUser = new Map<string, number>();

  for (const id of memberIds) {
    paidThisPeriodByUser.set(id, 0);
    shareThisPeriodByUser.set(id, 0);
    netBalanceByUser.set(id, 0);
  }

  let cycleTurnoverCents = 0;
  let cycleTransactionCount = 0;
  let totalSettledCents = 0;

  for (const expense of expenses) {
    if (expense.deleted_at) continue;

    const amountCents = Math.trunc(expense.amount_cents);
    const expenseMs = Date.parse(expense.expense_date);
    const inCycle =
      Number.isFinite(expenseMs) && expenseMs >= startMs && expenseMs < endMs;

    if (inCycle) {
      cycleTurnoverCents += amountCents;
      cycleTransactionCount += 1;
      paidThisPeriodByUser.set(
        expense.paid_by,
        (paidThisPeriodByUser.get(expense.paid_by) ?? 0) + amountCents,
      );
    }

    netBalanceByUser.set(
      expense.paid_by,
      (netBalanceByUser.get(expense.paid_by) ?? 0) + amountCents,
    );

    const breakdown = Array.isArray(expense.split_breakdown)
      ? expense.split_breakdown
      : [];
    for (const part of breakdown) {
      if (!part || typeof part.user_id !== "string") continue;
      const shareCents = Math.trunc(part.share_cents ?? 0);
      if (inCycle) {
        shareThisPeriodByUser.set(
          part.user_id,
          (shareThisPeriodByUser.get(part.user_id) ?? 0) + shareCents,
        );
      }
      netBalanceByUser.set(
        part.user_id,
        (netBalanceByUser.get(part.user_id) ?? 0) - shareCents,
      );
    }
  }

  for (const settlement of settlements) {
    if (settlement.status === "PENDING_CONFIRMATION") continue;
    const amountCents = Math.trunc(settlement.amount_cents);
    totalSettledCents += amountCents;
    netBalanceByUser.set(
      settlement.payer_id,
      (netBalanceByUser.get(settlement.payer_id) ?? 0) + amountCents,
    );
    netBalanceByUser.set(
      settlement.recipient_id,
      (netBalanceByUser.get(settlement.recipient_id) ?? 0) - amountCents,
    );
  }

  const userNetLedgerCents = netBalanceByUser.get(currentUserId) ?? 0;
  const isFullySettled = Array.from(netBalanceByUser.values()).every(
    (bal) => bal === 0,
  );

  return {
    cycleTurnoverCents,
    cycleTransactionCount,
    totalSettledCents,
    paidThisPeriodByUser,
    shareThisPeriodByUser,
    netBalanceByUser,
    userNetLedgerCents,
    isFullySettled,
  };
}
