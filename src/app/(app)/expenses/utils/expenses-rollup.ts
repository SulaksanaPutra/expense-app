import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import { clampAnchorDay, parseCycleParam } from "@/utils/cycles";
import { convertMinorUnitsToCurrency, safeInt } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export {
  getExpensePermissions,
  getUserShareCents,
  isBillingCycleClosedForWindow,
  isGroupSettledForUser,
  matchesExpenseCategory,
  parseCategoryParam,
  parseOwnershipParam,
  parsePageParam,
  parseSortParam,
  parseStatusParam,
  stepCycleSlugSafe,
} from "@/app/(app)/expenses/utils/expenses-helpers";

function getNextSettlementDate(cycleSlug: string, anchorDay = 1) {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safeCycle.split("-");
  const clamped = clampAnchorDay(anchorDay);
  const nextMonth = new Date(
    Date.UTC(Number.parseInt(yStr, 10), Number.parseInt(mStr, 10), clamped),
  );
  return {
    iso: nextMonth.toISOString().slice(0, 10),
    label: new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(nextMonth),
  };
}

export function createEmptyKpiSummary(
  displayCurrency = "USD",
  cycleSlug?: string,
) {
  const next = getNextSettlementDate(parseCycleParam(cycleSlug), 1);
  return {
    totalGroupExpensesCents: 0,
    previousCycleExpensesCents: 0,
    momDeltaPercent: null as number | null,
    transactionCount: 0,
    activeMemberCount: 0,
    personalShareCents: 0,
    personalShareOfTotalPercent: 0,
    personalShareCapCents: null as number | null,
    personalCapPercent: null as number | null,
    unsettledTotalCents: 0,
    pendingItemsCount: 0,
    pendingPeerCount: 0,
    youOweCount: 0,
    youOwePeerCount: 0,
    youOweCents: 0,
    owedToYouCount: 0,
    owedToYouCents: 0,
    netSettlementCents: 0,
    operationalBudgetCents: null as number | null,
    budgetUtilizationPercent: null as number | null,
    displayCurrency,
    hasMixedCurrencies: false,
    isFxRolledUp: false,
    nextSettlementDateIso: next.iso,
    nextSettlementDateLabel: next.label,
    categoryTotals: [] as Array<{
      category: string;
      amountCents: number;
      transactionCount: number;
    }>,
  };
}

export function computeExpensesKpiSummary(params: {
  scopedGroups: readonly {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay?: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupResource["currentUserRole"];
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      avatarUrl?: string | null;
      status: GroupMemberResource["status"];
    }>;
  }[];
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
}) {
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

  const convert = (cents: number, fromCurrency: string): number => {
    if (!Number.isFinite(cents)) return 0;
    if (isAllGroups) {
      return convertMinorUnitsToCurrency(
        cents,
        fromCurrency,
        targetCurrency,
        fxRatesToTarget,
      );
    }
    return Math.trunc(cents) || 0;
  };

  let totalGroupExpensesCents = 0;
  let transactionCount = 0;
  let personalShareCents = 0;
  const categoryMap = new Map<
    string,
    { category: string; amountCents: number; transactionCount: number }
  >();

  for (const summary of cycleSummaries) {
    if (!scopedGroupIds.has(summary.groupId)) continue;
    totalGroupExpensesCents += convert(
      summary.totalExpensesCents,
      summary.currency,
    );
    transactionCount += safeInt(summary.transactionCount);
    const myTotal = summary.memberTotals.find(
      (m) => m.userId === currentUserId,
    );
    if (myTotal) {
      personalShareCents += convert(myTotal.shareCents, summary.currency);
    }
    for (const cat of summary.categoryTotals) {
      const converted = convert(cat.amountCents, summary.currency);
      const catCount = safeInt(cat.transactionCount);
      const existing = categoryMap.get(cat.category);
      if (existing) {
        existing.amountCents += converted;
        existing.transactionCount += catCount;
      } else {
        categoryMap.set(cat.category, {
          category: cat.category,
          amountCents: converted,
          transactionCount: catCount,
        });
      }
    }
  }

  let previousCycleExpensesCents = 0;
  for (const prev of prevCycleSummaries) {
    if (!scopedGroupIds.has(prev.groupId)) continue;
    previousCycleExpensesCents += convert(
      prev.totalExpensesCents,
      prev.currency,
    );
  }

  const momDeltaPercent =
    previousCycleExpensesCents > 0
      ? Math.round(
          ((totalGroupExpensesCents - previousCycleExpensesCents) /
            previousCycleExpensesCents) *
            100,
        )
      : null;

  const scopedDebts = debts.filter(
    (d) =>
      scopedGroupIds.has(d.groupId) &&
      Number.isFinite(d.amountCents) &&
      d.amountCents > 0,
  );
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
      ? myBalances.reduce(
          (sum, b) => sum + convert(b.balanceCents, b.currency),
          0,
        )
      : owedToYouCents - youOweCents;
  const pendingItemsCount = myBalances.reduce(
    (sum, b) => sum + safeInt(b.unsettledExpenseCount),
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
    if (
      group.operationalBudgetCents !== null &&
      Number.isFinite(group.operationalBudgetCents) &&
      group.operationalBudgetCents > 0
    ) {
      hasBudget = true;
      budgetSum += convert(group.operationalBudgetCents, group.baseCurrency);
    }
  }
  const operationalBudgetCents = hasBudget && budgetSum > 0 ? budgetSum : null;

  const safePersonalShareCapCents =
    personalShareCapCents !== null && Number.isFinite(personalShareCapCents)
      ? Math.trunc(personalShareCapCents) || 0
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
    personalShareCapCents: safePersonalShareCapCents,
    personalCapPercent:
      safePersonalShareCapCents !== null && safePersonalShareCapCents > 0
        ? (personalShareCents / safePersonalShareCapCents) * 100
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
    budgetUtilizationPercent:
      operationalBudgetCents && operationalBudgetCents > 0
        ? (totalGroupExpensesCents / operationalBudgetCents) * 100
        : null,
    displayCurrency: targetCurrency,
    hasMixedCurrencies,
    isFxRolledUp,
    nextSettlementDateIso: next.iso,
    nextSettlementDateLabel: next.label,
    categoryTotals: Array.from(categoryMap.values()).sort(
      (a, b) =>
        b.amountCents - a.amountCents || a.category.localeCompare(b.category),
    ),
  };
}
