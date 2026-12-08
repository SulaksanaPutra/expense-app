import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import { parseCycleParam } from "@/utils/cycles";
import { convertMinorUnitsToCurrency } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { getNextSettlementDate } from "./dashboard-cycles";

type GroupStatus = GroupResource["status"];
type SplitMode = GroupResource["splitMode"];
type MemberRole = GroupMemberResource["role"];
type MemberStatus = GroupMemberResource["status"];

export {
  formatCycleRangePill,
  formatShortCycleLabel,
  getBillingCycleDateRange,
  getBillingCycleWindow,
  getUserShareCents,
  isBillingCycleClosedForWindow,
  stepCycleSlugSafe,
} from "./dashboard-cycles";

export interface LedgerGroupMemberSummary {
  userId: string;
  fullName: string;
  status: MemberStatus;
}

export interface LedgerGroupSummary {
  id: string;
  name: string;
  slug: string;
  status: GroupStatus;
  baseCurrency: string;
  splitMode: SplitMode;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay: number;
  autoSettleOnReset?: boolean;
  currentUserRole?: MemberRole | null;
  currentUserStatus?: MemberStatus | null;
  members: LedgerGroupMemberSummary[];
}

export interface DashboardCategoryTotal {
  category: string;
  amountCents: number;
  transactionCount: number;
}

export interface DashboardKpiSummary {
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
  categoryTotals: DashboardCategoryTotal[];
}

export function createEmptyKpiSummary(
  displayCurrency = "USD",
  cycleSlug?: string,
): DashboardKpiSummary {
  const next = getNextSettlementDate(parseCycleParam(cycleSlug), 1);
  return {
    totalGroupExpensesCents: 0,
    previousCycleExpensesCents: 0,
    momDeltaPercent: null,
    transactionCount: 0,
    activeMemberCount: 0,
    personalShareCents: 0,
    personalShareOfTotalPercent: 0,
    personalShareCapCents: null,
    personalCapPercent: null,
    unsettledTotalCents: 0,
    pendingItemsCount: 0,
    pendingPeerCount: 0,
    youOweCount: 0,
    youOwePeerCount: 0,
    youOweCents: 0,
    owedToYouCount: 0,
    owedToYouCents: 0,
    netSettlementCents: 0,
    operationalBudgetCents: null,
    budgetUtilizationPercent: null,
    displayCurrency,
    hasMixedCurrencies: false,
    isFxRolledUp: false,
    nextSettlementDateIso: next.iso,
    nextSettlementDateLabel: next.label,
    categoryTotals: [],
  };
}

export function computeDashboardKpiSummary(params: {
  scopedGroups: readonly LedgerGroupSummary[];
  balances: readonly GroupBalanceResource[];
  debts: readonly GroupDebtResource[];
  cycleSummaries: readonly GroupCycleSummaryResource[];
  prevCycleSummaries: readonly GroupCycleSummaryResource[];
  currentUserId: string;
  activeGroupId: string;
  cycleSlug: string;
  effectiveDisplayCurrency: string;
  personalShareCapCents?: number | null;
  fxRatesToTarget?: Readonly<Record<string, number>>;
}): DashboardKpiSummary {
  const {
    scopedGroups,
    balances,
    debts,
    cycleSummaries,
    prevCycleSummaries,
    currentUserId,
    activeGroupId,
    cycleSlug,
    effectiveDisplayCurrency,
    personalShareCapCents = null,
    fxRatesToTarget,
  } = params;

  const isAllGroups = !activeGroupId || activeGroupId === ALL_GROUPS_VALUE;
  const targetCurrency = (
    isAllGroups
      ? effectiveDisplayCurrency
      : (scopedGroups[0]?.baseCurrency ?? effectiveDisplayCurrency)
  )
    .trim()
    .toUpperCase();

  const scopedGroupIds = new Set(scopedGroups.map((g) => g.id));
  const uniqueCurrencies = new Set(
    scopedGroups.map((g) => g.baseCurrency.trim().toUpperCase()),
  );
  const hasMixedCurrencies = isAllGroups && uniqueCurrencies.size > 1;
  const isFxRolledUp =
    isAllGroups &&
    Array.from(uniqueCurrencies).some((code) => code !== targetCurrency);

  const convert = (cents: number, fromCurrency: string): number =>
    isAllGroups
      ? convertMinorUnitsToCurrency(
          cents,
          fromCurrency,
          targetCurrency,
          fxRatesToTarget,
        )
      : Math.trunc(cents);

  let totalGroupExpensesCents = 0;
  let transactionCount = 0;
  let personalShareCents = 0;
  const categoryMap = new Map<string, DashboardCategoryTotal>();

  for (const summary of cycleSummaries) {
    if (!scopedGroupIds.has(summary.groupId)) continue;
    totalGroupExpensesCents += convert(summary.totalExpensesCents, summary.currency);
    transactionCount += summary.transactionCount;
    const myMemberTotal = summary.memberTotals.find(
      (m) => m.userId === currentUserId,
    );
    if (myMemberTotal) {
      personalShareCents += convert(myMemberTotal.shareCents, summary.currency);
    }
    for (const cat of summary.categoryTotals) {
      const converted = convert(cat.amountCents, summary.currency);
      const existing = categoryMap.get(cat.category);
      if (existing) {
        existing.amountCents += converted;
        existing.transactionCount += cat.transactionCount;
      } else {
        categoryMap.set(cat.category, {
          category: cat.category,
          amountCents: converted,
          transactionCount: cat.transactionCount,
        });
      }
    }
  }

  let previousCycleExpensesCents = 0;
  for (const prevSummary of prevCycleSummaries) {
    if (!scopedGroupIds.has(prevSummary.groupId)) continue;
    previousCycleExpensesCents += convert(
      prevSummary.totalExpensesCents,
      prevSummary.currency,
    );
  }

  const momDeltaPercent =
    previousCycleExpensesCents > 0
      ? ((totalGroupExpensesCents - previousCycleExpensesCents) /
          previousCycleExpensesCents) *
        100
      : null;

  const scopedDebts = debts.filter((d) => scopedGroupIds.has(d.groupId));
  const youOweDebts = scopedDebts.filter((d) => d.payerId === currentUserId);
  const owedToYouDebts = scopedDebts.filter(
    (d) => d.recipientId === currentUserId,
  );

  const youOweCents = youOweDebts.reduce(
    (sum, d) => sum + convert(d.amountCents, d.currency),
    0,
  );
  const owedToYouCents = owedToYouDebts.reduce(
    (sum, d) => sum + convert(d.amountCents, d.currency),
    0,
  );

  const myBalances = balances.filter(
    (b) => scopedGroupIds.has(b.groupId) && b.userId === currentUserId,
  );
  const netSettlementCents =
    myBalances.length > 0
      ? myBalances.reduce((sum, b) => sum + convert(b.balanceCents, b.currency), 0)
      : owedToYouCents - youOweCents;

  const pendingItemsCount = myBalances.reduce(
    (sum, b) => sum + b.unsettledExpenseCount,
    0,
  );

  const youOwePeers = new Set(youOweDebts.map((d) => d.recipientId));
  const pendingPeers = new Set([
    ...youOweDebts.map((d) => d.recipientId),
    ...owedToYouDebts.map((d) => d.payerId),
  ]);

  let budgetSum = 0;
  let hasBudget = false;
  for (const group of scopedGroups) {
    if (group.operationalBudgetCents !== null && group.operationalBudgetCents > 0) {
      hasBudget = true;
      budgetSum += convert(group.operationalBudgetCents, group.baseCurrency);
    }
  }
  const operationalBudgetCents = hasBudget ? budgetSum : null;
  const budgetUtilizationPercent =
    operationalBudgetCents && operationalBudgetCents > 0
      ? (totalGroupExpensesCents / operationalBudgetCents) * 100
      : null;

  const activeMemberIds = new Set<string>();
  for (const group of scopedGroups) {
    for (const member of group.members) {
      if (member.status === "ACTIVE") activeMemberIds.add(member.userId);
    }
  }

  const anchorDay = isAllGroups
    ? 1
    : (scopedGroups[0]?.cycleResetDay ??
      scopedGroups[0]?.billingCycleAnchorDay ??
      1);
  const next = getNextSettlementDate(cycleSlug, anchorDay);

  const categoryTotals = Array.from(categoryMap.values()).sort(
    (a, b) => b.amountCents - a.amountCents || a.category.localeCompare(b.category),
  );

  return {
    totalGroupExpensesCents,
    previousCycleExpensesCents,
    momDeltaPercent,
    transactionCount,
    activeMemberCount: activeMemberIds.size,
    personalShareCents,
    personalShareOfTotalPercent:
      totalGroupExpensesCents > 0
        ? (personalShareCents / totalGroupExpensesCents) * 100
        : 0,
    personalShareCapCents,
    personalCapPercent:
      personalShareCapCents && personalShareCapCents > 0
        ? (personalShareCents / personalShareCapCents) * 100
        : null,
    unsettledTotalCents: youOweCents + owedToYouCents,
    pendingItemsCount,
    pendingPeerCount: pendingPeers.size,
    youOweCount: youOweDebts.length,
    youOwePeerCount: youOwePeers.size,
    youOweCents,
    owedToYouCount: owedToYouDebts.length,
    owedToYouCents,
    netSettlementCents,
    operationalBudgetCents,
    budgetUtilizationPercent,
    displayCurrency: targetCurrency,
    hasMixedCurrencies,
    isFxRolledUp,
    nextSettlementDateIso: next.iso,
    nextSettlementDateLabel: next.label,
    categoryTotals,
  };
}
