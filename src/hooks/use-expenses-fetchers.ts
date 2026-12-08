"use client";

import * as React from "react";
import type {
  BillingCycleResource,
  ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
import type { PaginationMeta } from "@/dto/common";
import type { ExpenseResource, ListExpensesResponse } from "@/dto/expenses";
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
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  stepCycleSlugSafe,
  type ExpenseOwnershipFilter,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
} from "@/app/(app)/expenses/components/expenses-rollup";

async function fetchJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  const raw = await res.text();
  let parsed: unknown = null;
  if (raw) {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch (err) {
      if (!res.ok) {
        throw new Error(`Request failed (${res.status})`, { cause: err });
      }
      throw new Error("Invalid JSON response from server", { cause: err });
    }
  }
  if (!res.ok) {
    const errMsg =
      parsed &&
      typeof parsed === "object" &&
      "error" in parsed &&
      typeof (parsed as { error?: unknown }).error === "string" &&
      (parsed as { error: string }).error.trim()
        ? (parsed as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  if (parsed === null) {
    throw new Error("Empty response from server");
  }
  return parsed as T;
}

export function useExpensesListFetch(params: {
  activeGroupId: string;
  cycle: string;
  selectedCategory: string;
  ownershipFilter: ExpenseOwnershipFilter;
  statusFilter: ExpenseStatusFilter;
  searchQuery: string;
  sortBy: ExpenseSortOption;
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

  const [serverExpenses, setServerExpenses] = React.useState<
    ExpenseResource[] | null
  >(null);
  const [serverPagination, setServerPagination] =
    React.useState<PaginationMeta | null>(null);
  const [listError, setListError] = React.useState<string | null>(null);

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
        const payload = await fetchJson<ListExpensesResponse>(
          `/api/expenses?${qs.toString()}`,
          controller.signal,
        );
        if (controller.signal.aborted) return;
        setServerExpenses(payload.data);
        if (payload.meta?.pagination) {
          setServerPagination(payload.meta.pagination);
        }
        setListError(null);
      } catch (err) {
        if (!controller.signal.aborted) {
          setListError(
            err instanceof Error
              ? err.message
              : "Unable to load expenses ledger.",
          );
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
    ownershipFilter,
    pageSize,
    refreshTick,
    searchQuery,
    selectedCategory,
    sortBy,
    statusFilter,
  ]);

  return { serverExpenses, serverPagination, listError };
}

export function useExpensesGroupMetricsFetch(params: {
  scopedGroupIdsKey: string;
  cycle: string;
  refreshTick: number;
}) {
  const { scopedGroupIdsKey, cycle, refreshTick } = params;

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
  const [metricsError, setMetricsError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!scopedGroupIdsKey) return;
    const groupIds = scopedGroupIdsKey.split(",").filter(Boolean);
    const prevCycle = stepCycleSlugSafe(cycle, -1);
    const controller = new AbortController();

    void (async () => {
      try {
        const perGroup = await Promise.all(
          groupIds.map(async (gid) => {
            const encId = encodeURIComponent(gid);
            const [bal, dbt, sum, prevSum, bcs] = await Promise.all([
              fetchJson<ListGroupBalancesResponse>(
                `/api/groups/${encId}/balances`,
                controller.signal,
              ),
              fetchJson<ListGroupDebtsResponse>(
                `/api/groups/${encId}/debts`,
                controller.signal,
              ),
              fetchJson<ListGroupCycleSummariesResponse>(
                `/api/groups/${encId}/cycle-summaries?cycleSlug=${encodeURIComponent(cycle)}`,
                controller.signal,
              ),
              fetchJson<ListGroupCycleSummariesResponse>(
                `/api/groups/${encId}/cycle-summaries?cycleSlug=${encodeURIComponent(prevCycle)}`,
                controller.signal,
              ),
              fetchJson<ListBillingCyclesResponse>(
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
        setMetricsError(null);
      } catch (err) {
        if (!controller.signal.aborted) {
          setMetricsError(
            err instanceof Error
              ? err.message
              : "Unable to load group balances and summaries.",
          );
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [cycle, refreshTick, scopedGroupIdsKey]);

  return {
    serverBalances,
    serverDebts,
    serverCycleSummaries,
    serverPrevCycleSummaries,
    serverBillingCycles,
    metricsError,
  };
}
