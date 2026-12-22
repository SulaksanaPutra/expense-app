"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type {
  BillingCycleResource,
  ListBillingCyclesResponse,
} from "@/dto/billing-cycles";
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
import type { ListGroupsResponse } from "@/dto/groups";
import type { GroupStateContextValue } from "@/components/shared/group-state-context";
import { groupKeys, normalizeGroupScopeKey } from "@/utils/query-keys";
import { ALL_GROUPS_VALUE, stepCycleSlug } from "@/utils/cycles";
import { fetchJsonOrEmptyList } from "@/utils/http";

export const GROUP_QUERY_STALE_TIME_MS = 30_000;
export const GROUP_QUERY_GC_TIME_MS = 5 * 60_000;

export function resolveScopedGroups<
  T extends { id: string; status?: string | null },
>(
  groups: readonly T[],
  activeGroupId: string,
  archivedGroupIds: readonly string[] = [],
): T[] {
  const archivedSet = new Set(archivedGroupIds);
  const nonArchived = groups.filter(
    (group) => group.status !== "ARCHIVED" && !archivedSet.has(group.id),
  );
  if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
    return nonArchived.filter((group) => group.id === activeGroupId);
  }
  return nonArchived;
}

export function useGroupsListQuery(
  initialGroups: GroupStateContextValue["groups"][number][] = [],
  userId: string = "anonymous",
) {
  const [initialDataUpdatedAt] = React.useState(() => Date.now());
  const hasInitialData = initialGroups.length > 0;

  return useQuery<GroupStateContextValue["groups"][number][], Error>({
    queryKey: groupKeys.list(userId),
    staleTime: GROUP_QUERY_STALE_TIME_MS,
    gcTime: GROUP_QUERY_GC_TIME_MS,
    initialData: hasInitialData ? initialGroups : undefined,
    initialDataUpdatedAt: hasInitialData ? initialDataUpdatedAt : undefined,
    queryFn: async ({ signal }) => {
      const response = await fetchJsonOrEmptyList<ListGroupsResponse>(
        "/api/groups",
        signal,
      );
      return Array.isArray(response.data) ? response.data : [];
    },
  });
}

export function useGroupMetricsQuery({
  groupIds,
  cycle,
  initialData,
  enabled = true,
}: {
  groupIds: readonly string[];
  cycle: string;
  initialData?: {
    balances?: GroupBalanceResource[];
    debts?: GroupDebtResource[];
    cycleSummaries?: GroupCycleSummaryResource[];
    prevCycleSummaries?: GroupCycleSummaryResource[];
    billingCycles?: BillingCycleResource[];
  };
  enabled?: boolean;
}) {
  const scopeKey = React.useMemo(
    () => normalizeGroupScopeKey(groupIds),
    [groupIds],
  );
  const [initialScopeKey] = React.useState(() => `${scopeKey}|${cycle}`);
  const [initialDataUpdatedAt] = React.useState(() => Date.now());
  const currentScopeToken = `${scopeKey}|${cycle}`;
  const isInitialScope = currentScopeToken === initialScopeKey;
  const hasExplicitGroupIds = groupIds.some((id) => id.trim().length > 0);
  const singleGroupId =
    hasExplicitGroupIds && scopeKey !== "all" && !scopeKey.includes(",")
      ? scopeKey
      : null;

  const seededData = React.useMemo(() => {
    if (!initialData || !isInitialScope) return undefined;
    return {
      balances: initialData.balances ?? [],
      debts: initialData.debts ?? [],
      cycleSummaries: initialData.cycleSummaries ?? [],
      prevCycleSummaries: initialData.prevCycleSummaries ?? [],
      billingCycles: initialData.billingCycles ?? [],
      scopeKey,
      cycle,
    };
  }, [cycle, initialData, isInitialScope, scopeKey]);

  return useQuery({
    queryKey: groupKeys.balancesBundle(scopeKey, cycle),
    enabled: enabled && hasExplicitGroupIds,
    staleTime: GROUP_QUERY_STALE_TIME_MS,
    gcTime: GROUP_QUERY_GC_TIME_MS,
    placeholderData: (previousData) => previousData,
    initialData: seededData,
    initialDataUpdatedAt: seededData ? initialDataUpdatedAt : undefined,
    queryFn: async ({ signal }) => {
      const prevCycle = stepCycleSlug(cycle, -1);
      const encId = singleGroupId ? encodeURIComponent(singleGroupId) : null;
      const encCycle = encodeURIComponent(cycle);
      const encPrevCycle = encodeURIComponent(prevCycle);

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
            ? `/api/groups/${encId}/cycle-summaries?cycleSlug=${encCycle}`
            : `/api/group-cycle-summaries?cycleSlug=${encCycle}`,
          signal,
        ),
        fetchJsonOrEmptyList<ListGroupCycleSummariesResponse>(
          encId
            ? `/api/groups/${encId}/cycle-summaries?cycleSlug=${encPrevCycle}`
            : `/api/group-cycle-summaries?cycleSlug=${encPrevCycle}`,
          signal,
        ),
        fetchJsonOrEmptyList<ListBillingCyclesResponse>(
          encId
            ? `/api/billing-cycles?groupId=${encId}`
            : "/api/billing-cycles",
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
        cycle,
      };
    },
  });
}
