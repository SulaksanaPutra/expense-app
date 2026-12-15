"use client";

import * as React from "react";
import type {
  BillingCycleResource,
  ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import type {
  ExpenseResource,
  ListExpensesRequest,
  ListExpensesResponse,
} from "@/dto/expenses";
import type {
  GroupBalanceResource,
  ListGroupBalancesResponse,
} from "@/dto/group-balances";
import type {
  GroupCycleSummaryResource,
  ListGroupCycleSummariesResponse,
} from "@/dto/group-cycle-summaries";
import type {
  GroupDebtResource,
  ListGroupDebtsResponse,
} from "@/dto/group-debts";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { stepCycleSlugSafe } from "@/components/shared/expenses/utils/expenses-rollup";

export function useExpensesListFetch(params: {
  activeGroupId: string;
  cycle: string;
  selectedCategory: string;
  ownershipFilter: NonNullable<ListExpensesRequest["ownership"]>;
  statusFilter: NonNullable<ListExpensesRequest["status"]>;
  searchQuery: string;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
  currentPage: number;
  pageSize: number;
  refreshTick: number;
}) {
  const {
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
  } = params;

  const groupCycleKey = `${activeGroupId}|${cycle}`;
  const scopeKey = `${groupCycleKey}|${selectedCategory}|${ownershipFilter}|${statusFilter}|${searchQuery.trim()}|${sortBy}|${currentPage}|${pageSize}`;
  const [initialGroupCycleKey] = React.useState(() => groupCycleKey);
  const [initialScopeKey] = React.useState(() => scopeKey);

  const [serverExpenses, setServerExpenses] = React.useState<
    ExpenseResource[] | null
  >(null);
  const [serverPagination, setServerPagination] =
    React.useState<
      NonNullable<ListExpensesResponse["meta"]>["pagination"] | null
    >(null);
  const [fetchedScopeKey, setFetchedScopeKey] = React.useState<string | null>(
    null,
  );
  const [fetchedGroupCycleKey, setFetchedGroupCycleKey] = React.useState<
    string | null
  >(null);
  const [listErrorState, setListErrorState] = React.useState<{
    scopeKey: string;
    message: string | null;
  }>({ scopeKey, message: null });

  React.useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      cycleSlug: cycle,
      page: String(currentPage),
      pageSize: String(pageSize),
    });
    if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
      qs.set("groupId", activeGroupId);
    }
    if (selectedCategory && selectedCategory !== "all") {
      qs.set("category", selectedCategory);
    }
    if (ownershipFilter !== "all") {
      qs.set("ownership", ownershipFilter);
    }
    if (statusFilter !== "all") {
      qs.set("status", statusFilter);
    }
    if (searchQuery.trim()) {
      qs.set("searchQuery", searchQuery.trim());
    }
    if (sortBy !== "date-desc") {
      qs.set("sortBy", sortBy);
    }

    void (async () => {
      try {
        const payload = await fetchJsonOrEmptyList<ListExpensesResponse>(
          `/api/expenses?${qs.toString()}`,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const nextExpenses = Array.isArray(payload.data) ? payload.data : [];
        const fallbackTotal = nextExpenses.length;
        const fallbackTotalPages = Math.max(
          1,
          Math.ceil(fallbackTotal / pageSize),
        );
        setServerExpenses(nextExpenses);
        setServerPagination(
          payload.meta?.pagination ?? {
            page: currentPage,
            pageSize,
            totalItems: fallbackTotal,
            totalPages: fallbackTotalPages,
            hasNextPage: currentPage < fallbackTotalPages,
            hasPreviousPage: currentPage > 1 && fallbackTotal > 0,
          },
        );
        setFetchedScopeKey(scopeKey);
        setFetchedGroupCycleKey(groupCycleKey);
        setListErrorState({ scopeKey, message: null });
      } catch (err) {
        if (!controller.signal.aborted) {
          setListErrorState({
            scopeKey,
            message:
              err instanceof Error
                ? err.message
                : "Unable to load expenses ledger.",
          });
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    activeGroupId,
    currentPage,
    cycle,
    groupCycleKey,
    ownershipFilter,
    pageSize,
    refreshTick,
    scopeKey,
    searchQuery,
    selectedCategory,
    sortBy,
    statusFilter,
  ]);

  const effectiveGroupCycleKey = fetchedGroupCycleKey ?? initialGroupCycleKey;
  const isGroupCycleStale = groupCycleKey !== effectiveGroupCycleKey;
  const listError =
    listErrorState.scopeKey === scopeKey ? listErrorState.message : null;
  const isScopePending =
    fetchedScopeKey !== scopeKey &&
    !(fetchedScopeKey === null && scopeKey === initialScopeKey);

  return {
    serverExpenses: isGroupCycleStale ? [] : serverExpenses,
    serverPagination: isGroupCycleStale ? null : serverPagination,
    listError,
    fetchedScopeKey,
    isGroupCycleStale,
    isLoading: isScopePending && listError === null,
  };
}

export function useExpensesGroupMetricsFetch(params: {
  scopedGroupIdsKey: string;
  cycle: string;
  refreshTick: number;
}) {
  const { scopedGroupIdsKey, cycle, refreshTick } = params;

  const scopeKey = `${scopedGroupIdsKey}|${cycle}`;
  const [initialScopeKey] = React.useState(() => scopeKey);

  const [serverBalances, setServerBalances] = React.useState<
    GroupBalanceResource[] | null
  >(null);
  const [serverDebts, setServerDebts] = React.useState<
    GroupDebtResource[] | null
  >(null);
  const [serverCycleSummaries, setServerCycleSummaries] = React.useState<
    GroupCycleSummaryResource[] | null
  >(null);
  const [serverPrevCycleSummaries, setServerPrevCycleSummaries] =
    React.useState<GroupCycleSummaryResource[] | null>(null);
  const [serverBillingCycles, setServerBillingCycles] = React.useState<
    BillingCycleResource[] | null
  >(null);
  const [fetchedScopeKey, setFetchedScopeKey] = React.useState<string | null>(
    null,
  );
  const [metricsErrorState, setMetricsErrorState] = React.useState<{
    scopeKey: string;
    message: string | null;
  }>({ scopeKey, message: null });

  React.useEffect(() => {
    if (!scopedGroupIdsKey) {
      return;
    }
    const groupIds = scopedGroupIdsKey.split(",").filter(Boolean);
    const prevCycle = stepCycleSlugSafe(cycle, -1);
    const controller = new AbortController();

    void (async () => {
      try {
        const perGroup = await Promise.all(
          groupIds.map(async (gid) => {
            const encId = encodeURIComponent(gid);
            const [bal, dbt, sum, prevSum, bcs] = await Promise.all([
              fetchJsonOrEmptyList<ListGroupBalancesResponse>(
                `/api/groups/${encId}/balances`,
                controller.signal,
              ),
              fetchJsonOrEmptyList<ListGroupDebtsResponse>(
                `/api/groups/${encId}/debts`,
                controller.signal,
              ),
              fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
                `/api/groups/${encId}/cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`,
                controller.signal,
              ),
              fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
                `/api/groups/${encId}/cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`,
                controller.signal,
              ),
              fetchJsonOrEmptyList<ListBillingCyclesResponse>(
                `/api/billing-cycles?groupId=${encId}`,
                controller.signal,
              ),
            ]);
            return {
              balances: bal.data,
              debts: dbt.data,
              summaries: sum.data,
              prevSummaries: prevSum.data,
              billingCycles: bcs.data,
            };
          }),
        );
        if (controller.signal.aborted) return;
        setServerBalances(perGroup.flatMap((r) => r.balances));
        setServerDebts(perGroup.flatMap((r) => r.debts));
        setServerCycleSummaries(perGroup.flatMap((r) => r.summaries));
        setServerPrevCycleSummaries(perGroup.flatMap((r) => r.prevSummaries));
        setServerBillingCycles(perGroup.flatMap((r) => r.billingCycles));
        setFetchedScopeKey(scopeKey);
        setMetricsErrorState({ scopeKey, message: null });
      } catch (err) {
        if (!controller.signal.aborted) {
          setMetricsErrorState({
            scopeKey,
            message:
              err instanceof Error
                ? err.message
                : "Unable to load group balances and summaries.",
          });
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [cycle, refreshTick, scopeKey, scopedGroupIdsKey]);

  const hasScopedGroups = scopedGroupIdsKey.length > 0;
  const isScopeCurrent = hasScopedGroups && fetchedScopeKey === scopeKey;
  const canUseInitial =
    hasScopedGroups &&
    fetchedScopeKey === null &&
    scopeKey === initialScopeKey;
  const metricsError =
    hasScopedGroups && metricsErrorState.scopeKey === scopeKey
      ? metricsErrorState.message
      : null;

  return {
    serverBalances: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? serverBalances
        : canUseInitial
          ? null
          : [],
    serverDebts: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? serverDebts
        : canUseInitial
          ? null
          : [],
    serverCycleSummaries: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? serverCycleSummaries
        : canUseInitial
          ? null
          : [],
    serverPrevCycleSummaries: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? serverPrevCycleSummaries
        : canUseInitial
          ? null
          : [],
    serverBillingCycles: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? serverBillingCycles
        : canUseInitial
          ? null
          : [],
    metricsError,
    fetchedScopeKey,
    isLoading:
      hasScopedGroups &&
      !isScopeCurrent &&
      !canUseInitial &&
      metricsError === null,
  };
}
