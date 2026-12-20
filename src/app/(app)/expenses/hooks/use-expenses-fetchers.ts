"use client";

import { expenseKeys } from "@/lib/query/expense-keys";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  ExpenseResource,
  ListExpensesRequest,
  ListExpensesResponse,
} from "@/dto/expenses";
import {
  GROUP_QUERY_STALE_TIME_MS,
  useGroupMetricsQuery,
  type GroupMetricsData,
} from "@/components/shared/hooks/use-group-queries";
import { fetchJsonOrEmptyList } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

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
  refreshTick?: number;
  initialData?: {
    expenses: ExpenseResource[];
    pagination?: NonNullable<ListExpensesResponse["meta"]>["pagination"];
  };
  initialDataUpdatedAt?: number;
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
    initialData,
    initialDataUpdatedAt,
  } = params;

  const trimmedSearch = searchQuery.trim();
  const groupCycleKey = `${activeGroupId}|${cycle}`;
  const scopeKey = `${groupCycleKey}|${selectedCategory}|${ownershipFilter}|${statusFilter}|${trimmedSearch}|${sortBy}|${currentPage}|${pageSize}`;
  const [initialGroupCycleKey] = React.useState(() => groupCycleKey);
  const [initialScopeKey] = React.useState(() => scopeKey);
  const isInitialScope = scopeKey === initialScopeKey;
  const resolvedInitialDataUpdatedAt = initialDataUpdatedAt ?? 0;

  const seededInitialData = React.useMemo(() => {
    if (!initialData || !isInitialScope) return undefined;
    const fallbackTotal = initialData.expenses.length;
    const fallbackTotalPages = Math.max(
      1,
      Math.ceil(fallbackTotal / pageSize),
    );
    return {
      expenses: initialData.expenses,
      pagination: initialData.pagination ?? {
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
  }, [
    currentPage,
    groupCycleKey,
    initialData,
    isInitialScope,
    pageSize,
    scopeKey,
  ]);

  const query = useQuery<{
    expenses: ExpenseResource[];
    pagination: NonNullable<ListExpensesResponse["meta"]>["pagination"];
    scopeKey: string;
    groupCycleKey: string;
  }>({
    queryKey: expenseKeys.list({
      activeGroupId,
      cycle,
      selectedCategory,
      ownershipFilter,
      statusFilter,
      trimmedSearch,
      sortBy,
      currentPage,
      pageSize,
    }),
    staleTime: GROUP_QUERY_STALE_TIME_MS,
    retry: false,
    placeholderData: (previousData) => previousData,
    initialData: seededInitialData,
    initialDataUpdatedAt: seededInitialData
      ? resolvedInitialDataUpdatedAt
      : undefined,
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
  initialData?: Partial<Omit<GroupMetricsData, "scopeKey" | "cycle">>;
  refreshTick?: number;
}) {
  const { scopedGroupIdsKey, cycle, initialData } = params;

  const groupIds = React.useMemo(
    () => scopedGroupIdsKey.split(",").filter(Boolean),
    [scopedGroupIdsKey],
  );
  const scopeKey = `${scopedGroupIdsKey}|${cycle}`;
  const [initialScopeKey] = React.useState(() => scopeKey);
  const hasScopedGroups = groupIds.length > 0;

  const query = useGroupMetricsQuery({
    groupIds,
    cycle,
    initialData,
    enabled: hasScopedGroups,
  });

  const fetchedScopeKey = query.data
    ? `${query.data.scopeKey}|${query.data.cycle}`
    : null;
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
