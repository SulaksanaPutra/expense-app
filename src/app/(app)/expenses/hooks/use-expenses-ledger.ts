"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
import type { ListExpensesRequest } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import { useDashboardFxRates } from "@/components/shared/hooks/use-fx-rates";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import {
  useExpensesGroupMetricsFetch,
  useExpensesListFetch,
} from "./use-expenses-fetchers";
import { useExpensesRealtimeSync } from "./use-expenses-realtime";

function createHighlightStore() {
  let currentId: string | null = null;
  let timerId: number | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const clearTimer = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };

  return {
    getSnapshot: () => currentId,
    getServerSnapshot: () => null,
    subscribe: (onStoreChange: () => void) => {
      listeners.add(onStoreChange);
      return () => {
        listeners.delete(onStoreChange);
        if (listeners.size === 0) {
          clearTimer();
        }
      };
    },
    trigger: (expenseId: string) => {
      clearTimer();
      currentId = expenseId;
      notify();
      timerId = window.setTimeout(() => {
        timerId = null;
        if (currentId === expenseId) {
          currentId = null;
          notify();
        }
      }, 950);
    },
  };
}

export function useExpensesLedgerState(params: {
  currentUserId: string;
  initialGroups: {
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
  shellGroups?: (ReturnType<typeof composeShellState>["groups"][number] & {
    members?: Array<{
      id: string;
      fullName: string;
      avatarUrl?: string | null;
    }>;
  })[];
  archivedGroupIds?: readonly string[];
  initialExpenses: ExpenseResource[];
  initialBalances?: GroupBalanceResource[];
  initialDebts?: GroupDebtResource[];
  initialCycleSummaries?: GroupCycleSummaryResource[];
  initialPrevCycleSummaries?: GroupCycleSummaryResource[];
  initialSettlements: SettlementResource[];
  initialBillingCycles: BillingCycleResource[];
  initialFxRates?: Readonly<Record<string, number>>;
  initialSummary?: ReturnType<typeof computeExpensesKpiSummary>;
  initialPagination?: NonNullable<ListExpensesResponse["meta"]>["pagination"];
  personalShareCapCents?: number | null;
  activeGroupId: string;
  cycle: string;
  searchQuery: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  selectedCategory: string;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  currentPage: number;
  pageSize: number;
  effectiveUserBaseCurrency: string;
}) {
  const {
    currentUserId,
    initialGroups,
    shellGroups,
    archivedGroupIds,
    initialExpenses,
    initialBalances = [],
    initialDebts = [],
    initialCycleSummaries = [],
    initialPrevCycleSummaries = [],
    initialSettlements,
    initialBillingCycles,
    initialFxRates,
    initialSummary,
    initialPagination,
    personalShareCapCents = null,
    activeGroupId,
    cycle,
    searchQuery,
    ownershipFilter,
    statusFilter,
    selectedCategory,
    sortBy,
    currentPage,
    pageSize,
    effectiveUserBaseCurrency,
  } = params;

  const addedScopeKey = `${activeGroupId}|${cycle}|${selectedCategory}|${ownershipFilter}|${statusFilter}|${searchQuery}|${sortBy}|${currentPage}`;
  const [addedExpensesState, setAddedExpensesState] = React.useState<{
    scopeKey: string;
    items: ExpenseResource[];
  }>({ scopeKey: addedScopeKey, items: [] });

  const scopedAddedExpenses = React.useMemo(
    () =>
      addedExpensesState.scopeKey === addedScopeKey
        ? addedExpensesState.items
        : [],
    [addedExpensesState, addedScopeKey],
  );

  const setAddedExpenses = React.useCallback<
    React.Dispatch<React.SetStateAction<ExpenseResource[]>>
  >(
    (updater) => {
      setAddedExpensesState((prev) => {
        const currentItems = prev.scopeKey === addedScopeKey ? prev.items : [];
        const nextItems =
          typeof updater === "function" ? updater(currentItems) : updater;
        return { scopeKey: addedScopeKey, items: nextItems };
      });
    },
    [addedScopeKey],
  );

  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseResource>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>(
    [],
  );
  const [highlightStore] = React.useState(createHighlightStore);
  const highlightedExpenseId = React.useSyncExternalStore(
    highlightStore.subscribe,
    highlightStore.getSnapshot,
    highlightStore.getServerSnapshot,
  );
  const initialExpenseIdsRef = React.useMemo<React.RefObject<Set<string>>>(
    () => ({
      current: new Set(initialExpenses.map((e) => e.id)),
    }),
    [initialExpenses],
  );

  const [refreshTick, setRefreshTick] = React.useState(0);
  const refreshLedger = React.useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const mergedGroups = React.useMemo<
    {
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
    }[]
  >(() => {
    const archivedIdSet = new Set(archivedGroupIds ?? []);
    const shellById = new Map((shellGroups ?? []).map((sg) => [sg.id, sg]));
    const byId = new Map<
      string,
      {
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
      }
    >();
    for (const g of initialGroups) {
      const sg = shellById.get(g.id);
      byId.set(g.id, {
        ...g,
        name: sg?.name ?? g.name,
        slug: sg?.slug ?? g.slug,
        status: sg?.status ?? g.status,
        baseCurrency: sg?.baseCurrency ?? g.baseCurrency,
        splitMode: sg?.splitMode ?? g.splitMode,
        currentUserRole: sg?.currentUserRole ?? g.currentUserRole,
        currentUserStatus: sg?.currentUserStatus ?? g.currentUserStatus,
      });
    }
    for (const sg of shellGroups ?? []) {
      if (!byId.has(sg.id)) {
        byId.set(sg.id, {
          id: sg.id,
          name: sg.name,
          slug: sg.slug ?? sg.id,
          status: sg.status,
          baseCurrency: sg.baseCurrency,
          splitMode: sg.splitMode ?? "EQUAL",
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          cycleResetDay: 1,
          autoSettleOnReset: true,
          currentUserRole: sg.currentUserRole ?? null,
          currentUserStatus: sg.currentUserStatus ?? null,
          members: (sg.members ?? []).map((m) => ({
            userId: m.id,
            fullName: m.fullName,
            avatarUrl: m.avatarUrl ?? null,
            status: "ACTIVE",
          })),
        });
      }
    }
    return Array.from(byId.values()).filter(
      (g) => g.status !== "ARCHIVED" && !archivedIdSet.has(g.id),
    );
  }, [archivedGroupIds, initialGroups, shellGroups]);

  const scopedGroups = React.useMemo(
    () =>
      !activeGroupId || activeGroupId === ALL_GROUPS_VALUE
        ? mergedGroups
        : mergedGroups.filter((g) => g.id === activeGroupId),
    [activeGroupId, mergedGroups],
  );

  const {
    serverExpenses,
    serverPagination,
    listError,
    isGroupCycleStale,
    isLoading: isListLoading,
  } = useExpensesListFetch({
    activeGroupId,
    cycle,
    selectedCategory,
    ownershipFilter,
    statusFilter,
    searchQuery,
    sortBy,
    currentPage,
    pageSize,
    refreshTick,
  });

  const scopedGroupIdsKey = React.useMemo(
    () =>
      scopedGroups
        .map((g) => g.id)
        .sort()
        .join(","),
    [scopedGroups],
  );
  const {
    serverBalances,
    serverDebts,
    serverCycleSummaries,
    serverPrevCycleSummaries,
    serverBillingCycles,
    metricsError,
    isLoading: isMetricsLoading,
  } = useExpensesGroupMetricsFetch({
    scopedGroupIdsKey,
    cycle,
    refreshTick,
  });

  const triggerExpenseHighlight = React.useCallback(
    (expenseId: string) => {
      highlightStore.trigger(expenseId);
    },
    [highlightStore],
  );

  useExpensesRealtimeSync({
    initialExpenseIdsRef,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
    triggerExpenseHighlight,
    refreshLedger,
  });

  const [addedSettlements, setAddedSettlements] = React.useState<
    SettlementResource[]
  >([]);
  const [addedBillingCycles, setAddedBillingCycles] = React.useState<
    BillingCycleResource[]
  >([]);

  const settlements = React.useMemo(() => {
    const byId = new Map<string, SettlementResource>();
    for (const item of addedSettlements) byId.set(item.id, item);
    for (const item of initialSettlements) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    return Array.from(byId.values());
  }, [addedSettlements, initialSettlements]);

  const billingCycles = React.useMemo(() => {
    const base = serverBillingCycles ?? initialBillingCycles;
    const byId = new Map<string, BillingCycleResource>();
    for (const bc of addedBillingCycles) byId.set(bc.id, bc);
    for (const bc of base) {
      if (!byId.has(bc.id)) byId.set(bc.id, bc);
    }
    return Array.from(byId.values());
  }, [addedBillingCycles, initialBillingCycles, serverBillingCycles]);

  const balances = serverBalances ?? initialBalances;
  const debts = serverDebts ?? initialDebts;
  const cycleSummaries = serverCycleSummaries ?? initialCycleSummaries;
  const prevCycleSummaries =
    serverPrevCycleSummaries ?? initialPrevCycleSummaries;

  const expenses = React.useMemo(() => {
    const baseSource = serverExpenses ?? initialExpenses;
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseResource>();
    for (const item of scopedAddedExpenses) {
      if (
        !deletedSet.has(item.id) &&
        (activeGroupId === ALL_GROUPS_VALUE || item.groupId === activeGroupId)
      ) {
        byId.set(item.id, item);
      }
    }
    for (const item of baseSource) {
      if (!deletedSet.has(item.id) && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values()).map((rawItem) =>
      rawItem.id in editedExpenses ? editedExpenses[rawItem.id] : rawItem,
    );
  }, [
    activeGroupId,
    deletedExpenseIds,
    editedExpenses,
    initialExpenses,
    scopedAddedExpenses,
    serverExpenses,
  ]);

  const liveFxRates = useDashboardFxRates(
    activeGroupId,
    effectiveUserBaseCurrency,
    scopedGroups,
  );

  const mergedFxRates = React.useMemo<
    Record<string, number> | undefined
  >(() => {
    if (!initialFxRates && !liveFxRates) return undefined;
    return { ...(initialFxRates ?? {}), ...(liveFxRates ?? {}) };
  }, [initialFxRates, liveFxRates]);

  const kpi = React.useMemo(() => {
    if (
      initialSummary &&
      serverCycleSummaries === null &&
      initialCycleSummaries.length === 0
    ) {
      return initialSummary;
    }
    return computeExpensesKpiSummary({
      scopedGroups,
      balances,
      debts,
      cycleSummaries,
      prevCycleSummaries,
      currentUserId,
      activeGroupId,
      cycleSlug: cycle,
      effectiveDisplayCurrency: effectiveUserBaseCurrency,
      personalShareCapCents,
      fxRatesToTarget: mergedFxRates,
    });
  }, [
    activeGroupId,
    balances,
    currentUserId,
    cycle,
    cycleSummaries,
    debts,
    effectiveUserBaseCurrency,
    initialCycleSummaries.length,
    mergedFxRates,
    initialSummary,
    personalShareCapCents,
    prevCycleSummaries,
    scopedGroups,
    serverCycleSummaries,
  ]);

  const pagination =
    serverPagination ?? (isGroupCycleStale ? null : initialPagination) ?? null;
  const syncError = listError ?? metricsError ?? null;
  const isLoading = isListLoading || isMetricsLoading;

  return {
    mergedGroups,
    expenses,
    balances,
    debts,
    settlements,
    billingCycles,
    kpi,
    pagination,
    isLoading,
    syncError,
    highlightedExpenseId,
    triggerExpenseHighlight,
    refreshLedger,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
    setAddedSettlements,
    setAddedBillingCycles,
  };
}

export {
  computeExpensesKpiSummary,
  isGroupSettledForUser,
  matchesExpenseCategory,
  parseOwnershipParam,
  parseSortParam,
  parseStatusParam,
  stepCycleSlugSafe,
} from "@/app/(app)/expenses/utils/expenses-rollup";
export { useExpensesFilters } from "./use-expenses-filters";
