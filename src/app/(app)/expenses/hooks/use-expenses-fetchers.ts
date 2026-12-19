"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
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
import { stepCycleSlugSafe } from "@/app/(app)/expenses/utils/expenses-rollup";

const EXPENSES_QUERY_STALE_TIME_MS = 30_000;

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

  const trimmedSearch = searchQuery.trim();
  const groupCycleKey = `${activeGroupId}|${cycle}`;
  const scopeKey = `${groupCycleKey}|${selectedCategory}|${ownershipFilter}|${statusFilter}|${trimmedSearch}|${sortBy}|${currentPage}|${pageSize}`;
  const [initialGroupCycleKey] = React.useState(() => groupCycleKey);
  const [initialScopeKey] = React.useState(() => scopeKey);

  const query = useQuery<{
    expenses: ExpenseResource[];
    pagination: NonNullable<ListExpensesResponse["meta"]>["pagination"];
    scopeKey: string;
    groupCycleKey: string;
  }>({
    queryKey: [
      "expenses",
      "list",
      activeGroupId,
      cycle,
      selectedCategory,
      ownershipFilter,
      statusFilter,
      trimmedSearch,
      sortBy,
      currentPage,
      pageSize,
      refreshTick,
    ],
    staleTime: EXPENSES_QUERY_STALE_TIME_MS,
    retry: false,
    placeholderData: (previousData) => previousData,
    queryFn: async ({ signal }) => {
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
      if (trimmedSearch) {
        qs.set("searchQuery", trimmedSearch);
      }
      if (sortBy !== "date-desc") {
        qs.set("sortBy", sortBy);
      }

      const payload = await fetchJsonOrEmptyList<ListExpensesResponse>(
        `/api/expenses?${qs.toString()}`,
        signal,
      );
      const nextExpenses = Array.isArray(payload.data) ? payload.data : [];
      const fallbackTotal = nextExpenses.length;
      const fallbackTotalPages = Math.max(
        1,
        Math.ceil(fallbackTotal / pageSize),
      );
      return {
        expenses: nextExpenses,
        pagination: payload.meta?.pagination ?? {
          page: currentPage,
          pageSize,
          totalItems: fallbackTotal,
          totalPages: fallbackTotalPages,
          hasNextPage: currentPage < fallbackTotalPages,
          hasPreviousPage: currentPage > 1 && fallbackTotal > 0,
        },
        scopeKey,
        groupCycleKey,
      };
    },
  });

  const serverExpenses = query.data ? query.data.expenses : null;
  const serverPagination = query.data ? query.data.pagination : null;
  const fetchedScopeKey = query.data?.scopeKey ?? null;
  const fetchedGroupCycleKey = query.data?.groupCycleKey ?? null;
  const effectiveGroupCycleKey = fetchedGroupCycleKey ?? initialGroupCycleKey;
  const isGroupCycleStale = groupCycleKey !== effectiveGroupCycleKey;
  const listError = query.error
    ? query.error instanceof Error
      ? query.error.message
      : "Unable to load expenses ledger."
    : null;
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
  const hasScopedGroups = scopedGroupIdsKey.length > 0;

  const query = useQuery<{
    balances: GroupBalanceResource[];
    debts: GroupDebtResource[];
    cycleSummaries: GroupCycleSummaryResource[];
    prevCycleSummaries: GroupCycleSummaryResource[];
    billingCycles: BillingCycleResource[];
    scopeKey: string;
  }>({
    queryKey: [
      "expenses",
      "groupMetrics",
      scopedGroupIdsKey,
      cycle,
      refreshTick,
    ],
    enabled: hasScopedGroups,
    staleTime: EXPENSES_QUERY_STALE_TIME_MS,
    retry: false,
    placeholderData: (previousData) => previousData,
    queryFn: async ({ signal }) => {
      const groupIds = scopedGroupIdsKey.split(",").filter(Boolean);
      const prevCycle = stepCycleSlugSafe(cycle, -1);
      const singleGroupId = groupIds.length === 1 ? groupIds[0] : null;
      const encId = singleGroupId ? encodeURIComponent(singleGroupId) : null;
      const [bal, dbt, sum, prevSum, bcs] = await Promise.all([
        fetchJsonOrEmptyList<ListGroupBalancesResponse>(
          encId
            ? `/api/groups/${encId}/balances`
            : "/api/group-balances/active",
          signal,
        ),
        fetchJsonOrEmptyList<ListGroupDebtsResponse>(
          encId ? `/api/groups/${encId}/debts` : "/api/group-debts",
          signal,
        ),
        fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
          encId
            ? `/api/groups/${encId}/cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`
            : `/api/group-cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`,
          signal,
        ),
        fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
          encId
            ? `/api/groups/${encId}/cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`
            : `/api/group-cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`,
          signal,
        ),
        fetchJsonOrEmptyList<ListBillingCyclesResponse>(
          encId ? `/api/billing-cycles?groupId=${encId}` : "/api/billing-cycles",
          signal,
        ),
      ]);
      return {
        balances: bal.data,
        debts: dbt.data,
        cycleSummaries: sum.data,
        prevCycleSummaries: prevSum.data,
        billingCycles: bcs.data,
        scopeKey,
      };
    },
  });

  const fetchedScopeKey = query.data?.scopeKey ?? null;
  const isScopeCurrent = hasScopedGroups && fetchedScopeKey === scopeKey;
  const canUseInitial =
    hasScopedGroups && fetchedScopeKey === null && scopeKey === initialScopeKey;
  const metricsError =
    hasScopedGroups && query.error
      ? query.error instanceof Error
        ? query.error.message
        : "Unable to load group balances and summaries."
      : null;

  return {
    serverBalances: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? (query.data?.balances ?? null)
        : canUseInitial
          ? null
          : [],
    serverDebts: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? (query.data?.debts ?? null)
        : canUseInitial
          ? null
          : [],
    serverCycleSummaries: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? (query.data?.cycleSummaries ?? null)
        : canUseInitial
          ? null
          : [],
    serverPrevCycleSummaries: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? (query.data?.prevCycleSummaries ?? null)
        : canUseInitial
          ? null
          : [],
    serverBillingCycles: !hasScopedGroups
      ? []
      : isScopeCurrent
        ? (query.data?.billingCycles ?? null)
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
