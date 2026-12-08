import type {
  BillingCycle,
  Expense,
  Group,
  GroupMember,
  Settlement,
  SplitBreakdownItem,
} from "@/types";
import { parseCycleParam } from "@/utils/cycles";
import { convertMinorUnitsToCurrency } from "@/utils/money";
import {
  computeGroupMemberNetBalances,
  computeMemberNetBalancesFromEdges,
  computeMultiGroupDebtEdges,
  computePairwiseGroupDebtEdges,
  computePerGroupDebtEdges,
  simplifyBipartiteGroupDebts,
  type DebtExpenseInput,
  type DebtGroupContext,
  type DebtMemberProfile,
  type DebtSettlementInput,
  type MemberSettlementHandle,
  type SimplifiedDebtEdge,
} from "./debt-simplification";

export {
  computeGroupMemberNetBalances,
  computeMemberNetBalancesFromEdges,
  computeMultiGroupDebtEdges,
  computePairwiseGroupDebtEdges,
  computePerGroupDebtEdges,
  simplifyBipartiteGroupDebts,
  type DebtExpenseInput,
  type DebtGroupContext,
  type DebtMemberProfile,
  type DebtSettlementInput,
  type MemberSettlementHandle,
  type SimplifiedDebtEdge,
};

export interface ExpenseLockEvaluation {
  isCycleClosed: boolean;
  isSettledByWatermark: boolean;
  isLocked: boolean;
  isSettledForUser: boolean;
}

export interface CategoryTotalItem {
  category: string;
  amountCents: number;
  count: number;
}

export interface ExpensesKpiSummary {
  totalGroupExpensesCents: number;
  previousCycleExpensesCents: number;
  momDeltaPercent: number | null;
  transactionCount: number;
  activeMemberCount: number;
  personalShareCents: number;
  personalShareOfTotalPercent: number;
  personalShareCapCents: number | null;
  personalCapPercent: number | null;
  unsettledTotalCents: number;
  pendingItemsCount: number;
  pendingPeerCount: number;
  youOweCount: number;
  youOwePeerCount: number;
  youOweCents: number;
  owedToYouCount: number;
  owedToYouCents: number;
  netSettlementCents: number;
  operationalBudgetCents: number | null;
  budgetUtilizationPercent: number | null;
  displayCurrency: string;
  hasMixedCurrencies: boolean;
  isFxRolledUp: boolean;
  nextSettlementDateIso: string;
  nextSettlementDateLabel: string;
  categoryTotals: CategoryTotalItem[];
}

export interface PeerBalanceSummary {
  userId: string;
  name: string;
  groupId: string;
  currency: string;
  netBalanceCents: number;
  paidThisPeriodCents: number;
  shareThisPeriodCents: number;
}

export interface GroupLedgerMetrics {
  cycleTurnoverCents: number;
  totalSettledCents: number;
  cycleTransactionCount: number;
  userNetLedgerCents: number;
  netBalanceByUser: Map<string, number>;
}

export type LedgerBillingCycleInput = Pick<
  BillingCycle,
  "group_id" | "period_start" | "period_end" | "status"
>;

export type LedgerSettlementWatermarkInput = Pick<
  Settlement,
  "group_id" | "payer_id" | "recipient_id" | "status" | "settled_at"
>;

export type LedgerGroupInfo = Pick<
  Group,
  | "id"
  | "name"
  | "base_currency"
  | "operational_budget_cents"
  | "billing_cycle_anchor_day"
  | "cycle_reset_day"
  | "auto_settle_on_reset"
> & {
  members: Array<
    Pick<GroupMember, "user_id" | "status"> & {
      name: string;
      settlementHandles?: MemberSettlementHandle[];
    }
  >;
};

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

export function getCycleSlugForDate(isoDate: string, anchorDay = 1): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  }
  const safeAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
  let year = parsed.getUTCFullYear();
  let month = parsed.getUTCMonth();
  const day = parsed.getUTCDate();
  if (day < safeAnchor) {
    month -= 1;
    if (month < 0) {
      month = 11;
      year -= 1;
    }
  }
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

export function getNextGroupSettlementDate(
  anchorDay = 1,
  referenceDate: Date = new Date(),
): { isoDate: string; label: string } {
  const safeAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
  const year = referenceDate.getUTCFullYear();
  const month = referenceDate.getUTCMonth();
  const day = referenceDate.getUTCDate();

  let targetYear = year;
  let targetMonth = month;
  if (day >= safeAnchor) {
    targetMonth += 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear += 1;
    }
  }

  const target = new Date(Date.UTC(targetYear, targetMonth, safeAnchor));
  const isoDate = target.toISOString().slice(0, 10);
  const label = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(target);

  return { isoDate, label };
}

export function getBillingCycleDateRange(
  cycleSlug: string,
  anchorDay = 1,
): { periodStart: string; periodEnd: string } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endInclusiveMs = Date.UTC(
    year,
    monthIdx + 1,
    clampedAnchor - 1,
    0,
    0,
    0,
    0,
  );
  return {
    periodStart: new Date(startMs).toISOString().slice(0, 10),
    periodEnd: new Date(endInclusiveMs).toISOString().slice(0, 10),
  };
}

export function isExpenseInCycleWindow(
  expenseDateIso: string,
  cycleSlug: string,
  anchorDay = 1,
): boolean {
  const expMs = Date.parse(expenseDateIso);
  if (!Number.isFinite(expMs)) return false;
  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  return expMs >= startMs && expMs < endMs;
}

export function isBillingCycleClosedForWindow(
  groupId: string,
  cycleSlug: string,
  anchorDay: number,
  billingCycles: readonly LedgerBillingCycleInput[],
): boolean {
  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  const windowStartIso = new Date(startMs).toISOString().slice(0, 10);
  const windowEndIso = new Date(endMs).toISOString().slice(0, 10);

  return billingCycles.some((bc) => {
    if (bc.group_id !== groupId || bc.status !== "CLOSED") return false;
    const bcStart = bc.period_start.slice(0, 10);
    const bcEnd = bc.period_end.slice(0, 10);
    return (
      (bcStart <= windowStartIso && bcEnd >= windowStartIso) ||
      (bcStart < windowEndIso && bcEnd >= windowEndIso) ||
      (bcStart >= windowStartIso && bcStart < windowEndIso)
    );
  });
}

export function evaluateExpenseLockAndSettlement(params: {
  expense: Pick<
    Expense,
    | "id"
    | "group_id"
    | "paid_by"
    | "expense_date"
    | "is_locked"
    | "split_breakdown"
  >;
  currentUserId: string;
  billingCycles: readonly LedgerBillingCycleInput[];
  settlements: readonly LedgerSettlementWatermarkInput[];
}): ExpenseLockEvaluation {
  const { expense, currentUserId, billingCycles, settlements } = params;
  const expMs = Date.parse(expense.expense_date);
  const expDateStr = Number.isFinite(expMs)
    ? new Date(expMs).toISOString().slice(0, 10)
    : "";

  const isCycleClosed = billingCycles.some((bc) => {
    if (bc.group_id !== expense.group_id || bc.status !== "CLOSED") return false;
    if (!expDateStr) return false;
    const start = bc.period_start.slice(0, 10);
    const end = bc.period_end.slice(0, 10);
    return expDateStr >= start && expDateStr <= end;
  });

  const breakdown: readonly SplitBreakdownItem[] = Array.isArray(
    expense.split_breakdown,
  )
    ? expense.split_breakdown
    : [];

  const participantIds = new Set<string>([expense.paid_by]);
  for (const part of breakdown) {
    if (part && typeof part.user_id === "string" && part.share_cents !== 0) {
      participantIds.add(part.user_id);
    }
  }

  let isSettledByWatermark = false;
  let userWatermarkSettled = false;

  for (const s of settlements) {
    if (
      s.group_id !== expense.group_id ||
      s.status === "PENDING_CONFIRMATION"
    ) {
      continue;
    }
    const settledMs = Date.parse(s.settled_at);
    if (!Number.isFinite(settledMs) || !Number.isFinite(expMs)) continue;
    if (settledMs < expMs) continue;

    if (participantIds.has(s.payer_id) && participantIds.has(s.recipient_id)) {
      isSettledByWatermark = true;
      if (
        expense.paid_by === currentUserId ||
        s.payer_id === currentUserId ||
        s.recipient_id === currentUserId
      ) {
        userWatermarkSettled = true;
      }
    }
  }

  const userShare =
    breakdown.find((b) => b.user_id === currentUserId)?.share_cents ?? 0;

  let isSettledForUser = false;
  if (isCycleClosed || userWatermarkSettled) {
    isSettledForUser = true;
  } else if (expense.paid_by !== currentUserId && userShare === 0) {
    isSettledForUser = true;
  } else if (
    expense.paid_by === currentUserId &&
    breakdown.every(
      (b) => b.user_id === currentUserId || b.share_cents === 0,
    )
  ) {
    isSettledForUser = true;
  }

  return {
    isCycleClosed,
    isSettledByWatermark,
    isLocked: expense.is_locked || isCycleClosed || isSettledByWatermark,
    isSettledForUser,
  };
}

export function getUserShareCents(
  expense: Pick<Expense, "split_breakdown">,
  userId: string,
): number {
  const breakdown: readonly SplitBreakdownItem[] = Array.isArray(
    expense.split_breakdown,
  )
    ? expense.split_breakdown
    : [];
  const entry = breakdown.find((item) => item.user_id === userId);
  return entry ? Math.trunc(entry.share_cents) : 0;
}

export function matchesExpenseCategory(
  expenseCategory: string,
  selectedCategory: string,
): boolean {
  if (!selectedCategory || selectedCategory === "all") return true;
  const expLower = expenseCategory.trim().toLowerCase();
  const selLower = selectedCategory.trim().toLowerCase();
  if (expLower === selLower) return true;
  if (selLower === "groceries") return expLower.includes("grocer");
  if (selLower === "utilities") return expLower.includes("utilit");
  if (selLower === "dining") {
    return expLower.includes("dining") || expLower.includes("food & drink");
  }
  if (selLower === "travel") {
    return (
      expLower.includes("travel") ||
      expLower.includes("transit") ||
      expLower.includes("transport")
    );
  }
  return false;
}

export function stepCycleSlugSafe(
  cycleSlug: string,
  deltaMonths: number,
): string {
  const safe = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safe.split("-");
  const d = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10) - 1 + deltaMonths,
      1,
    ),
  );
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function filterAndSortExpenses(params: {
  expenses: readonly Expense[];
  activeGroupId: string;
  cycleSlug?: string;
  currentUserId: string;
  anchorDayByGroup?: ReadonlyMap<string, number>;
  lockByExpenseId?: ReadonlyMap<string, ExpenseLockEvaluation>;
  ownership?: "all" | "paid-by-me" | "split-with-me";
  status?: "all" | "settled" | "pending";
  searchQuery?: string;
  category?: string;
  sortBy?:
    | "date-desc"
    | "date-asc"
    | "amount-desc"
    | "amount-asc"
    | "share-desc";
}): Expense[] {
  const {
    expenses,
    activeGroupId,
    cycleSlug,
    currentUserId,
    anchorDayByGroup,
    lockByExpenseId,
    ownership = "all",
    status = "all",
    searchQuery = "",
    category = "all",
    sortBy = "date-desc",
  } = params;

  const q = searchQuery.trim().toLowerCase();
  const safeCycle = cycleSlug ? parseCycleParam(cycleSlug) : null;

  const filtered = expenses.filter((exp) => {
    if (exp.deleted_at) return false;
    if (activeGroupId !== "all" && exp.group_id !== activeGroupId) {
      return false;
    }

    if (safeCycle) {
      const anchorDay = anchorDayByGroup?.get(exp.group_id) ?? 1;
      if (!isExpenseInCycleWindow(exp.expense_date, safeCycle, anchorDay)) {
        return false;
      }
    }

    if (ownership === "paid-by-me" && exp.paid_by !== currentUserId) {
      return false;
    }

    if (ownership === "split-with-me") {
      const userShare = getUserShareCents(exp, currentUserId);
      if (exp.paid_by === currentUserId || userShare === 0) {
        return false;
      }
    }

    const lockEval = lockByExpenseId?.get(exp.id);
    const isSettled =
      lockEval !== undefined
        ? lockEval.isSettledForUser || lockEval.isLocked
        : exp.is_locked;
    if (status === "settled" && !isSettled) {
      return false;
    }
    if (status === "pending" && isSettled) {
      return false;
    }

    if (!matchesExpenseCategory(exp.category, category)) {
      return false;
    }

    if (q) {
      const haystack = `${exp.description} ${exp.category}`.toLowerCase();
      if (!haystack.includes(q)) {
        return false;
      }
    }

    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case "date-asc":
        return (
          Date.parse(a.expense_date) - Date.parse(b.expense_date) ||
          a.id.localeCompare(b.id)
        );
      case "amount-desc":
        return (
          b.amount_cents - a.amount_cents ||
          Date.parse(b.expense_date) - Date.parse(a.expense_date)
        );
      case "amount-asc":
        return (
          a.amount_cents - b.amount_cents ||
          Date.parse(b.expense_date) - Date.parse(a.expense_date)
        );
      case "share-desc": {
        const shareA = getUserShareCents(a, currentUserId);
        const shareB = getUserShareCents(b, currentUserId);
        return (
          shareB - shareA ||
          Date.parse(b.expense_date) - Date.parse(a.expense_date)
        );
      }
      case "date-desc":
      default:
        return (
          Date.parse(b.expense_date) - Date.parse(a.expense_date) ||
          b.id.localeCompare(a.id)
        );
    }
  });
}

export function computeGroupLedgerMetrics(params: {
  expenses: readonly DebtExpenseInput[];
  settlements: readonly DebtSettlementInput[];
  memberIds: readonly string[];
  currentUserId: string;
  cycleSlug: string;
  anchorDay?: number;
}): GroupLedgerMetrics {
  const {
    expenses,
    settlements,
    memberIds,
    currentUserId,
    cycleSlug,
    anchorDay = 1,
  } = params;

  if (expenses.length === 0 && settlements.length === 0) {
    const emptyMap = new Map<string, number>();
    for (const id of memberIds) {
      emptyMap.set(id, 0);
    }
    return {
      cycleTurnoverCents: 0,
      totalSettledCents: 0,
      cycleTransactionCount: 0,
      userNetLedgerCents: 0,
      netBalanceByUser: emptyMap,
    };
  }

  const groupId =
    expenses[0]?.group_id ?? settlements[0]?.group_id ?? "";
  const netBalanceByUser = computeGroupMemberNetBalances({
    groupId,
    memberIds,
    expenses,
    settlements,
  });

  let cycleTurnoverCents = 0;
  let cycleTransactionCount = 0;
  for (const exp of expenses) {
    if (exp.deleted_at) continue;
    const expDate =
      "expense_date" in exp && typeof exp.expense_date === "string"
        ? exp.expense_date
        : null;
    if (expDate && !isExpenseInCycleWindow(expDate, cycleSlug, anchorDay)) {
      continue;
    }
    cycleTurnoverCents += Math.trunc(exp.amount_cents);
    cycleTransactionCount += 1;
  }

  let totalSettledCents = 0;
  for (const s of settlements) {
    if (s.status === "PENDING_CONFIRMATION") continue;
    totalSettledCents += Math.trunc(s.amount_cents);
  }

  return {
    cycleTurnoverCents,
    totalSettledCents,
    cycleTransactionCount,
    userNetLedgerCents: netBalanceByUser.get(currentUserId) ?? 0,
    netBalanceByUser,
  };
}

export function computeExpensesKpiSummary(params: {
  expenses: readonly Expense[];
  groups: readonly LedgerGroupInfo[];
  settlements: readonly Settlement[];
  activeGroupId: string;
  cycleSlug: string;
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  lockByExpenseId?: ReadonlyMap<string, ExpenseLockEvaluation>;
  fxRates?: Readonly<Record<string, number>>;
  referenceDate?: Date;
}): ExpensesKpiSummary {
  const {
    expenses,
    groups,
    settlements,
    activeGroupId,
    cycleSlug,
    currentUserId,
    userBaseCurrency,
    personalShareCapCents,
    lockByExpenseId,
    fxRates,
    referenceDate = new Date(),
  } = params;

  const isAllGroups = activeGroupId === "all";
  const scopedGroups = isAllGroups
    ? groups
    : groups.filter((g) => g.id === activeGroupId);
  const groupById = new Map<string, LedgerGroupInfo>(
    groups.map((g) => [g.id, g]),
  );

  const normalizedUserCurrency = (userBaseCurrency || "USD")
    .trim()
    .toUpperCase();
  const currencies = Array.from(
    new Set(
      scopedGroups.map((g) => (g.base_currency || "USD").trim().toUpperCase()),
    ),
  );
  const hasMixedCurrencies = currencies.length > 1;
  const displayCurrency = isAllGroups
    ? normalizedUserCurrency
    : (scopedGroups[0]?.base_currency || normalizedUserCurrency)
        .trim()
        .toUpperCase();
  const isFxRolledUp =
    isAllGroups && currencies.some((code) => code !== displayCurrency);

  const toDisplayMinorUnits = (
    amountMinor: number,
    sourceCurrency: string,
  ): number => {
    if (!isAllGroups) return Math.trunc(amountMinor);
    return convertMinorUnitsToCurrency(
      amountMinor,
      sourceCurrency || displayCurrency,
      displayCurrency,
      fxRates,
    );
  };

  const prevCycleSlug = stepCycleSlugSafe(cycleSlug, -1);

  let totalGroupExpensesCents = 0;
  let previousCycleExpensesCents = 0;
  let transactionCount = 0;
  let personalShareCents = 0;
  let pendingItemsCount = 0;
  const pendingExpensePeers = new Set<string>();
  const categoryTotalsMap = new Map<
    string,
    { amountCents: number; count: number }
  >();

  for (const exp of expenses) {
    if (exp.deleted_at) continue;
    if (!isAllGroups && exp.group_id !== activeGroupId) continue;

    const grp = groupById.get(exp.group_id);
    const anchorDay = grp?.billing_cycle_anchor_day ?? 1;
    const expCurrency = (grp?.base_currency || exp.currency || displayCurrency)
      .trim()
      .toUpperCase();

    if (isExpenseInCycleWindow(exp.expense_date, cycleSlug, anchorDay)) {
      const convertedAmount = toDisplayMinorUnits(
        exp.amount_cents,
        expCurrency,
      );
      const convertedShare = toDisplayMinorUnits(
        getUserShareCents(exp, currentUserId),
        expCurrency,
      );
      totalGroupExpensesCents += convertedAmount;
      transactionCount += 1;
      personalShareCents += convertedShare;

      const lockEval = lockByExpenseId?.get(exp.id);
      const isSettled =
        lockEval !== undefined
          ? lockEval.isSettledForUser || lockEval.isLocked
          : exp.is_locked;
      if (!isSettled) {
        pendingItemsCount += 1;
        if (exp.paid_by !== currentUserId) {
          pendingExpensePeers.add(exp.paid_by);
        } else {
          for (const part of exp.split_breakdown) {
            if (part.user_id !== currentUserId && part.share_cents !== 0) {
              pendingExpensePeers.add(part.user_id);
            }
          }
        }
      }

      const catEntry = categoryTotalsMap.get(exp.category) ?? {
        amountCents: 0,
        count: 0,
      };
      catEntry.amountCents += convertedAmount;
      catEntry.count += 1;
      categoryTotalsMap.set(exp.category, catEntry);
    } else if (
      isExpenseInCycleWindow(exp.expense_date, prevCycleSlug, anchorDay)
    ) {
      previousCycleExpensesCents += toDisplayMinorUnits(
        exp.amount_cents,
        expCurrency,
      );
    }
  }

  const momDeltaPercent =
    previousCycleExpensesCents > 0
      ? Math.round(
          ((totalGroupExpensesCents - previousCycleExpensesCents) /
            previousCycleExpensesCents) *
            1000,
        ) / 10
      : null;

  const personalShareOfTotalPercent =
    totalGroupExpensesCents > 0
      ? Math.round((personalShareCents / totalGroupExpensesCents) * 1000) / 10
      : 0;

  const effectivePersonalShareCapCents =
    personalShareCapCents != null &&
    !isAllGroups &&
    normalizedUserCurrency !== displayCurrency
      ? convertMinorUnitsToCurrency(
          personalShareCapCents,
          normalizedUserCurrency,
          displayCurrency,
          fxRates,
        )
      : personalShareCapCents;

  const personalCapPercent =
    effectivePersonalShareCapCents !== null &&
    effectivePersonalShareCapCents > 0
      ? Math.round(
          (personalShareCents / effectivePersonalShareCapCents) * 1000,
        ) / 10
      : null;

  const uniqueMemberIds = new Set<string>();
  let totalOperationalBudgetCents = 0;
  let hasAnyOperationalBudget = false;
  for (const g of scopedGroups) {
    if (g.operational_budget_cents !== null && g.operational_budget_cents > 0) {
      hasAnyOperationalBudget = true;
      totalOperationalBudgetCents += toDisplayMinorUnits(
        g.operational_budget_cents,
        g.base_currency,
      );
    }
    for (const m of g.members) {
      if (m.status === "ACTIVE") {
        uniqueMemberIds.add(m.user_id);
      }
    }
  }

  const operationalBudgetCents = hasAnyOperationalBudget
    ? totalOperationalBudgetCents
    : null;
  const budgetUtilizationPercent =
    operationalBudgetCents !== null && operationalBudgetCents > 0
      ? Math.round((totalGroupExpensesCents / operationalBudgetCents) * 1000) /
        10
      : null;

  let youOweCents = 0;
  let youOweCount = 0;
  let owedToYouCents = 0;
  let owedToYouCount = 0;
  const youOwePeers = new Set<string>();
  const pendingDebtPeers = new Set<string>();

  for (const group of scopedGroups) {
    const debtGroup: DebtGroupContext = {
      id: group.id,
      name: group.name,
      base_currency: group.base_currency,
      members: group.members.map((m) => ({
        userId: m.user_id,
        name: m.name,
        ...(m.settlementHandles
          ? { settlementHandles: m.settlementHandles }
          : {}),
      })),
    };
    const edges = computePerGroupDebtEdges({
      group: debtGroup,
      expenses,
      settlements,
    });
    for (const edge of edges) {
      const convertedEdgeCents = toDisplayMinorUnits(
        edge.amountCents,
        edge.currency || group.base_currency,
      );
      if (edge.payerId === currentUserId) {
        youOweCents += convertedEdgeCents;
        youOweCount += 1;
        youOwePeers.add(edge.recipientId);
        pendingDebtPeers.add(edge.recipientId);
      } else if (edge.recipientId === currentUserId) {
        owedToYouCents += convertedEdgeCents;
        owedToYouCount += 1;
        pendingDebtPeers.add(edge.payerId);
      }
    }
  }

  const netSettlementCents = owedToYouCents - youOweCents;
  const unsettledTotalCents = youOweCents + owedToYouCents;
  const resolvedPendingItemsCount =
    pendingItemsCount > 0 ? pendingItemsCount : youOweCount + owedToYouCount;
  const pendingPeerCount =
    pendingDebtPeers.size > 0
      ? pendingDebtPeers.size
      : pendingExpensePeers.size;

  const autoSettleGroups = scopedGroups.filter(
    (g) => g.auto_settle_on_reset !== false,
  );
  const candidateResetGroups =
    autoSettleGroups.length > 0 ? autoSettleGroups : scopedGroups;
  const nextSettlement =
    candidateResetGroups.length > 0
      ? candidateResetGroups
          .map((g) =>
            getNextGroupSettlementDate(
              g.cycle_reset_day ?? g.billing_cycle_anchor_day ?? 1,
              referenceDate,
            ),
          )
          .sort((a, b) => a.isoDate.localeCompare(b.isoDate))[0]
      : getNextGroupSettlementDate(1, referenceDate);

  const categoryTotals = Array.from(categoryTotalsMap.entries())
    .map(([category, data]) => ({
      category,
      amountCents: data.amountCents,
      count: data.count,
    }))
    .sort(
      (a, b) =>
        b.amountCents - a.amountCents || a.category.localeCompare(b.category),
    );

  return {
    totalGroupExpensesCents,
    previousCycleExpensesCents,
    momDeltaPercent,
    transactionCount,
    activeMemberCount: uniqueMemberIds.size,
    personalShareCents,
    personalShareOfTotalPercent,
    personalShareCapCents: effectivePersonalShareCapCents,
    personalCapPercent,
    unsettledTotalCents,
    pendingItemsCount: resolvedPendingItemsCount,
    pendingPeerCount,
    youOweCount,
    youOwePeerCount: youOwePeers.size,
    youOweCents,
    owedToYouCount,
    owedToYouCents,
    netSettlementCents,
    operationalBudgetCents,
    budgetUtilizationPercent,
    displayCurrency,
    hasMixedCurrencies,
    isFxRolledUp,
    nextSettlementDateIso: nextSettlement.isoDate,
    nextSettlementDateLabel: nextSettlement.label,
    categoryTotals,
  };
}

export function computePeerBalances(params: {
  groups: readonly LedgerGroupInfo[];
  expenses: readonly Expense[];
  settlements: readonly Settlement[];
  activeGroupId: string;
  cycleSlug: string;
}): PeerBalanceSummary[] {
  const { groups, expenses, settlements, activeGroupId, cycleSlug } = params;
  const scopedGroups =
    activeGroupId === "all"
      ? groups
      : groups.filter((g) => g.id === activeGroupId);
  const safeCycle = parseCycleParam(cycleSlug);

  const balances: PeerBalanceSummary[] = [];

  for (const group of scopedGroups) {
    const netByUser = computeGroupMemberNetBalances({
      groupId: group.id,
      memberIds: group.members.map((m) => m.user_id),
      expenses,
      settlements,
    });

    const paidThisPeriodByUser = new Map<string, number>();
    const shareThisPeriodByUser = new Map<string, number>();

    for (const exp of expenses) {
      if (exp.group_id !== group.id || exp.deleted_at) continue;
      if (
        !isExpenseInCycleWindow(
          exp.expense_date,
          safeCycle,
          group.billing_cycle_anchor_day,
        )
      ) {
        continue;
      }
      paidThisPeriodByUser.set(
        exp.paid_by,
        (paidThisPeriodByUser.get(exp.paid_by) ?? 0) +
          Math.trunc(exp.amount_cents),
      );
      for (const part of exp.split_breakdown) {
        if (!part || typeof part.user_id !== "string") continue;
        shareThisPeriodByUser.set(
          part.user_id,
          (shareThisPeriodByUser.get(part.user_id) ?? 0) +
            Math.trunc(part.share_cents),
        );
      }
    }

    for (const member of group.members) {
      balances.push({
        userId: member.user_id,
        name: member.name,
        groupId: group.id,
        currency: group.base_currency,
        netBalanceCents: netByUser.get(member.user_id) ?? 0,
        paidThisPeriodCents: paidThisPeriodByUser.get(member.user_id) ?? 0,
        shareThisPeriodCents: shareThisPeriodByUser.get(member.user_id) ?? 0,
      });
    }
  }

  return balances;
}

export function isValidIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}
