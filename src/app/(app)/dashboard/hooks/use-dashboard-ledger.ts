"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getBillingCycleWindow } from "@/app/(app)/dashboard/utils/dashboard-cycles";
import { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";
import { resolveGroupCycleAnchorDay } from "@/utils/cycles";
import { useDashboardFxRates } from "@/components/shared/hooks/use-fx-rates";
import { useGroupMetricsQuery } from "@/components/shared/hooks/use-group-queries";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type {
  ListRemindersResponse,
  ReminderCooldownResource,
} from "@/dto/reminders";
import type {
  ListSettlementsResponse,
  SettlementResource,
} from "@/dto/settlements";
import {
  dashboardKeys,
  invalidateGroupDomain,
  normalizeGroupScopeKey,
} from "@/utils/query-keys";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export { useIsDesktop } from "@/components/shell/hooks/use-is-desktop";
export {
  formatCycleRangePill,
  formatShortCycleLabel,
} from "@/app/(app)/dashboard/utils/dashboard-rollup";

function isExpenseInBillingCycle(
  expenseDate: string,
  cycleSlug: string,
  anchorDay: number,
): boolean {
  const parsedMs = /^\d{4}-\d{2}-\d{2}$/.test(expenseDate)
    ? Date.parse(`${expenseDate}T00:00:00.000Z`)
    : Date.parse(expenseDate);
  if (!Number.isFinite(parsedMs)) return false;
  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  return parsedMs >= startMs && parsedMs < endMs;
}

export function useDashboardLedgerState(params: {
  initialExpenses: ExpenseResource[];
  initialTotalExpenseCount?: number;
  initialBalances?: GroupBalanceResource[];
  initialDebts?: GroupDebtResource[];
  initialCycleSummaries?: GroupCycleSummaryResource[];
  initialPrevCycleSummaries?: GroupCycleSummaryResource[];
  initialSettlements?: SettlementResource[];
  initialBillingCycles: BillingCycleResource[];
  initialReminderCooldowns?: ReminderCooldownResource[];
  initialFxRates?: Record<string, number>;
  scopedGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  }[];
  currentUserId: string;
  personalShareCapCents?: number | null;
  activeGroupId: string;
  cycle: string;
  effectiveDisplayCurrency: string;
}) {
  const {
    initialExpenses,
    initialTotalExpenseCount,
    initialBalances = [],
    initialDebts = [],
    initialCycleSummaries = [],
    initialPrevCycleSummaries = [],
    initialSettlements = [],
    initialBillingCycles,
    initialReminderCooldowns = [],
    initialFxRates,
    scopedGroups,
    currentUserId,
    personalShareCapCents = null,
    activeGroupId,
    cycle,
    effectiveDisplayCurrency,
  } = params;

  const scopedGroupIds = React.useMemo(
    () => scopedGroups.map((g) => g.id),
    [scopedGroups],
  );
  const scopedGroupIdsKey = React.useMemo(
    () => normalizeGroupScopeKey(scopedGroupIds),
    [scopedGroupIds],
  );
  const hasScopedGroups = scopedGroupIds.length > 0;
  const scopeKey = `${activeGroupId}|${cycle}|${hasScopedGroups ? scopedGroupIdsKey : ""}`;
  const [initialScopeKey] = React.useState(() => scopeKey);
  const [initialDataUpdatedAt] = React.useState(() => Date.now());

  const [addedExpensesState, setAddedExpensesState] = React.useState<{
    scopeKey: string;
    items: ExpenseResource[];
  }>({ scopeKey, items: [] });
  const [editedExpensesState, setEditedExpensesState] = React.useState<{
    scopeKey: string;
    items: Record<string, ExpenseResource>;
  }>({ scopeKey, items: {} });
  const [deletedExpenseIdsState, setDeletedExpenseIdsState] = React.useState<{
    scopeKey: string;
    items: string[];
  }>({ scopeKey, items: [] });

  const [prevScopeKey, setPrevScopeKey] = React.useState(scopeKey);
  if (prevScopeKey !== scopeKey) {
    setPrevScopeKey(scopeKey);
    setAddedExpensesState({ scopeKey, items: [] });
    setEditedExpensesState({ scopeKey, items: {} });
    setDeletedExpenseIdsState({ scopeKey, items: [] });
  }

  const addedExpenses = React.useMemo(
    () =>
      addedExpensesState.scopeKey === scopeKey ? addedExpensesState.items : [],
    [addedExpensesState, scopeKey],
  );
  const editedExpenses = React.useMemo(
    () =>
      editedExpensesState.scopeKey === scopeKey
        ? editedExpensesState.items
        : {},
    [editedExpensesState, scopeKey],
  );
  const deletedExpenseIds = React.useMemo(
    () =>
      deletedExpenseIdsState.scopeKey === scopeKey
        ? deletedExpenseIdsState.items
        : [],
    [deletedExpenseIdsState, scopeKey],
  );

  const setAddedExpenses = React.useCallback<
    React.Dispatch<React.SetStateAction<ExpenseResource[]>>
  >(
    (updater) => {
      setAddedExpensesState((prev) => {
        const current = prev.scopeKey === scopeKey ? prev.items : [];
        const next = typeof updater === "function" ? updater(current) : updater;
        return { scopeKey, items: next };
      });
    },
    [scopeKey],
  );

  const setEditedExpenses = React.useCallback<
    React.Dispatch<React.SetStateAction<Record<string, ExpenseResource>>>
  >(
    (updater) => {
      setEditedExpensesState((prev) => {
        const current = prev.scopeKey === scopeKey ? prev.items : {};
        const next = typeof updater === "function" ? updater(current) : updater;
        return { scopeKey, items: next };
      });
    },
    [scopeKey],
  );

  const setDeletedExpenseIds = React.useCallback<
    React.Dispatch<React.SetStateAction<string[]>>
  >(
    (updater) => {
      setDeletedExpenseIdsState((prev) => {
        const current = prev.scopeKey === scopeKey ? prev.items : [];
        const next = typeof updater === "function" ? updater(current) : updater;
        return { scopeKey, items: next };
      });
    },
    [scopeKey],
  );

  const hasFetch = typeof fetch === "function";
  const isInitialScope = scopeKey === initialScopeKey;
  const queryClient = useQueryClient();

  const queryKey = React.useMemo(
    () =>
      dashboardKeys.ledger(
        activeGroupId,
        cycle,
        hasScopedGroups ? scopedGroupIdsKey : "",
      ),
    [activeGroupId, cycle, hasScopedGroups, scopedGroupIdsKey],
  );

  const refreshSummary = React.useCallback(() => {
    const targetGroupId =
      activeGroupId && activeGroupId !== ALL_GROUPS_VALUE
        ? activeGroupId
        : undefined;
    void queryClient.invalidateQueries({ queryKey });
    void invalidateGroupDomain(queryClient, {
      groupId: targetGroupId,
      cycle,
      scope: "metrics",
    });
  }, [activeGroupId, cycle, queryClient, queryKey]);

  const liveFxRates = useDashboardFxRates(
    activeGroupId,
    effectiveDisplayCurrency,
    scopedGroups,
  );

  const mergedFxRates = React.useMemo<
    Record<string, number> | undefined
  >(() => {
    if (!initialFxRates && !liveFxRates) return undefined;
    return { ...(initialFxRates ?? {}), ...(liveFxRates ?? {}) };
  }, [initialFxRates, liveFxRates]);

  const initialMetricsData = React.useMemo(
    () => ({
      balances: initialBalances,
      debts: initialDebts,
      cycleSummaries: initialCycleSummaries,
      prevCycleSummaries: initialPrevCycleSummaries,
      billingCycles: initialBillingCycles,
    }),
    [
      initialBalances,
      initialBillingCycles,
      initialCycleSummaries,
      initialDebts,
      initialPrevCycleSummaries,
    ],
  );

  const metricsQuery = useGroupMetricsQuery({
    groupIds: scopedGroupIds,
    cycle,
    initialData: isInitialScope ? initialMetricsData : undefined,
    enabled: hasScopedGroups && hasFetch,
  });

  const initialSnapshotData = React.useMemo(
    () =>
      isInitialScope && hasScopedGroups
        ? {
            expenses: initialExpenses,
            totalExpenseCount:
              initialTotalExpenseCount ?? initialExpenses.length,
            settlements: initialSettlements,
            reminderCooldowns: initialReminderCooldowns,
          }
        : undefined,
    [
      hasScopedGroups,
      initialExpenses,
      initialReminderCooldowns,
      initialSettlements,
      initialTotalExpenseCount,
      isInitialScope,
    ],
  );

  const ledgerQuery = useQuery<{
    expenses: ExpenseResource[];
    totalExpenseCount: number;
    settlements: SettlementResource[];
    reminderCooldowns: ReminderCooldownResource[];
  }>({
    queryKey,
    enabled: hasScopedGroups && hasFetch,
    staleTime: 30_000,
    initialData: initialSnapshotData,
    initialDataUpdatedAt: initialSnapshotData
      ? initialDataUpdatedAt
      : undefined,
    queryFn: async ({ signal }) => {
      const isSingleGroup = Boolean(
        activeGroupId && activeGroupId !== ALL_GROUPS_VALUE,
      );
      const singleGroupId =
        scopedGroupIds.length === 1 ? scopedGroupIds[0] : null;
      const encSingleId = singleGroupId
        ? encodeURIComponent(singleGroupId)
        : null;

      const expensesQs = new URLSearchParams({
        cycleSlug: cycle,
        page: "1",
        pageSize: "50",
      });
      if (isSingleGroup) expensesQs.set("groupId", activeGroupId);

      const remindersUrl = isSingleGroup
        ? `/api/reminders?groupId=${encodeURIComponent(activeGroupId)}`
        : "/api/reminders";

      const settlementsUrl = encSingleId
        ? `/api/settlements?groupId=${encSingleId}&page=1&pageSize=50`
        : "/api/settlements?page=1&pageSize=100";

      const [expensesRes, remindersRes, settlementsRes] = await Promise.all([
        fetchJsonOrEmptyList<ListExpensesResponse>(
          `/api/expenses?${expensesQs.toString()}`,
          signal,
        ),
        fetchJsonOrEmptyList<ListRemindersResponse>(remindersUrl, signal),
        fetchJsonOrEmptyList<ListSettlementsResponse>(settlementsUrl, signal),
      ]);

      const nextExpenses = Array.isArray(expensesRes.data)
        ? expensesRes.data
        : initialExpenses;
      const nextReminders = Array.isArray(remindersRes.data)
        ? remindersRes.data
        : initialReminderCooldowns;

      return {
        expenses: nextExpenses,
        totalExpenseCount: expensesRes.meta?.totalCount ?? nextExpenses.length,
        settlements: settlementsRes.data,
        reminderCooldowns: nextReminders,
      };
    },
  });

  const activeSnapshot = hasScopedGroups ? (ledgerQuery.data ?? null) : null;
  const fetchedMetricsScopeKey = metricsQuery.data
    ? `${metricsQuery.data.scopeKey}|${metricsQuery.data.cycle}`
    : null;
  const isMetricsScopeCurrent =
    hasScopedGroups &&
    fetchedMetricsScopeKey === `${scopedGroupIdsKey}|${cycle}`;
  const activeMetrics = isMetricsScopeCurrent
    ? (metricsQuery.data ?? null)
    : null;
  const canUseInitialProps =
    hasScopedGroups &&
    activeSnapshot === null &&
    activeMetrics === null &&
    isInitialScope;
  const firstError = ledgerQuery.error ?? metricsQuery.error;
  const syncError =
    hasScopedGroups && firstError
      ? firstError instanceof Error
        ? firstError.message
        : "Unable to refresh dashboard data."
      : null;

  const baseExpenses = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.expenses ??
          (canUseInitialProps ? initialExpenses : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialExpenses],
  );
  const ledgerExpenses = React.useMemo(() => {
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseResource>();
    const groupById = new Map(scopedGroups.map((g) => [g.id, g]));
    for (const item of addedExpenses) {
      if (
        deletedSet.has(item.id) ||
        (activeGroupId !== ALL_GROUPS_VALUE && item.groupId !== activeGroupId)
      ) {
        continue;
      }
      const anchorDay = resolveGroupCycleAnchorDay(groupById.get(item.groupId));
      if (isExpenseInBillingCycle(item.expenseDate, cycle, anchorDay)) {
        byId.set(item.id, item);
      }
    }
    for (const item of baseExpenses) {
      if (!deletedSet.has(item.id) && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values())
      .map((rawItem) =>
        rawItem.id in editedExpenses ? editedExpenses[rawItem.id] : rawItem,
      )
      .sort(
        (a, b) =>
          Date.parse(b.expenseDate) - Date.parse(a.expenseDate) ||
          b.id.localeCompare(a.id),
      );
  }, [
    activeGroupId,
    addedExpenses,
    baseExpenses,
    cycle,
    deletedExpenseIds,
    editedExpenses,
    scopedGroups,
  ]);

  const serverBalances = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeMetrics?.balances ??
          (canUseInitialProps ? initialBalances : [])),
    [activeMetrics, canUseInitialProps, hasScopedGroups, initialBalances],
  );
  const serverDebts = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeMetrics?.debts ?? (canUseInitialProps ? initialDebts : [])),
    [activeMetrics, canUseInitialProps, hasScopedGroups, initialDebts],
  );
  const serverCycleSummaries = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeMetrics?.cycleSummaries ??
          (canUseInitialProps ? initialCycleSummaries : [])),
    [activeMetrics, canUseInitialProps, hasScopedGroups, initialCycleSummaries],
  );
  const serverPrevCycleSummaries = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeMetrics?.prevCycleSummaries ??
          (canUseInitialProps ? initialPrevCycleSummaries : [])),
    [
      activeMetrics,
      canUseInitialProps,
      hasScopedGroups,
      initialPrevCycleSummaries,
    ],
  );
  const serverSettlements = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.settlements ??
          (canUseInitialProps ? initialSettlements : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialSettlements],
  );
  const serverBillingCycles = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeMetrics?.billingCycles ??
          (canUseInitialProps ? initialBillingCycles : [])),
    [activeMetrics, canUseInitialProps, hasScopedGroups, initialBillingCycles],
  );
  const serverReminderCooldowns = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.reminderCooldowns ??
          (canUseInitialProps ? initialReminderCooldowns : [])),
    [
      activeSnapshot,
      canUseInitialProps,
      hasScopedGroups,
      initialReminderCooldowns,
    ],
  );

  const kpi = React.useMemo(
    () =>
      computeDashboardKpiSummary({
        scopedGroups,
        balances: serverBalances,
        debts: serverDebts,
        cycleSummaries: serverCycleSummaries,
        prevCycleSummaries: serverPrevCycleSummaries,
        currentUserId,
        activeGroupId,
        cycleSlug: cycle,
        effectiveDisplayCurrency,
        personalShareCapCents,
        fxRatesToTarget: mergedFxRates,
      }),
    [
      activeGroupId,
      currentUserId,
      cycle,
      effectiveDisplayCurrency,
      mergedFxRates,
      personalShareCapCents,
      scopedGroups,
      serverBalances,
      serverCycleSummaries,
      serverDebts,
      serverPrevCycleSummaries,
    ],
  );

  const totalCycleExpensesCount = !hasScopedGroups
    ? 0
    : activeSnapshot !== null
      ? activeSnapshot.totalExpenseCount
      : canUseInitialProps
        ? (initialTotalExpenseCount ?? ledgerExpenses.length)
        : ledgerExpenses.length;

  const isMetricsLoading =
    hasScopedGroups && hasFetch && !isMetricsScopeCurrent;
  const isLoading =
    hasScopedGroups &&
    hasFetch &&
    (ledgerQuery.isPending || isMetricsLoading) &&
    !canUseInitialProps &&
    syncError === null;

  return {
    ledgerExpenses,
    serverSettlements,
    serverBillingCycles,
    serverReminderCooldowns,
    kpi,
    groupDebts: serverDebts,
    totalCycleExpensesCount,
    isLoading,
    syncError,
    refreshSummary,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
  };
}
