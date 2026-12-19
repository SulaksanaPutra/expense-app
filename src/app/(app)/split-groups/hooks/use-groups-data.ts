"use client";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupSettingResource } from "@/dto/group-settings";
import type { GroupResource } from "@/dto/groups";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import {
  GROUP_QUERY_GC_TIME_MS,
  GROUP_QUERY_STALE_TIME_MS,
} from "@/components/shared/hooks/use-group-queries";
import { groupKeys, invalidateGroupDomain } from "@/lib/query/group-keys";
import { fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";

export type SplitGroupViewItem = ReturnType<
  typeof composeSplitGroupViewModel
> & {
  isCurrentCycleClosed?: boolean;
  auditLogs?: GroupAuditLogResource[];
};

export type SplitGroupsServerData = {
  cycleSlug: string;
  activeGroups: SplitGroupViewItem[];
  archivedGroups: SplitGroupViewItem[];
  reminderCooldowns: ReminderCooldownResource[];
};

export function useGroupsData({
  cycle,
  initialCycleSlug,
  currentUserId,
}: {
  cycle: string;
  initialCycleSlug: string;
  currentUserId?: string | null;
}) {
  const queryClient = useQueryClient();
  const [hasManualReload, setHasManualReload] = React.useState(false);
  const forceListRefetchRef = React.useRef(false);

  const normalizedUserId = currentUserId ?? "anonymous";
  const shouldFetch = cycle !== initialCycleSlug || hasManualReload;
  const queryKey = React.useMemo(
    () => groupKeys.splitGroupsView(cycle, normalizedUserId),
    [cycle, normalizedUserId],
  );

  const groupsQuery = useQuery<SplitGroupsServerData>({
    queryKey,
    enabled: shouldFetch,
    staleTime: GROUP_QUERY_STALE_TIME_MS,
    gcTime: GROUP_QUERY_GC_TIME_MS,
    queryFn: async ({ signal }) => {
      const forceListRefetch = forceListRefetchRef.current;
      forceListRefetchRef.current = false;
      const listStaleTime = forceListRefetch ? 0 : GROUP_QUERY_STALE_TIME_MS;
      const [groups, remindersPayload] = await Promise.all([
        forceListRefetch
          ? fetchJsonOrEmptyList<{ data: GroupResource[] }>(
              "/api/groups",
              signal,
            ).then((payload) => {
              const nextList = Array.isArray(payload.data) ? payload.data : [];
              queryClient.setQueryData<GroupResource[]>(
                groupKeys.list(normalizedUserId),
                nextList,
              );
              return nextList;
            })
          : queryClient.fetchQuery<GroupResource[]>({
              queryKey: groupKeys.list(normalizedUserId),
              staleTime: listStaleTime,
              gcTime: GROUP_QUERY_GC_TIME_MS,
              queryFn: async ({ signal: listSignal }) => {
                const payload = await fetchJsonOrEmptyList<{
                  data: GroupResource[];
                }>("/api/groups", listSignal ?? signal);
                return Array.isArray(payload.data) ? payload.data : [];
              },
            }),
        fetchJsonOrEmptyList<{ data: ReminderCooldownResource[] }>(
          "/api/reminders",
          signal,
        ),
      ]);

      const groupList = Array.isArray(groups) ? groups : [];
      const reminders = Array.isArray(remindersPayload.data)
        ? remindersPayload.data
        : [];

      const encodedCycle = encodeURIComponent(cycle);
      const [allActiveBalances, allActiveDebts, allActiveSummaries] =
        await Promise.all([
          queryClient.fetchQuery<GroupBalanceResource[]>({
            queryKey: groupKeys.balances("all"),
            staleTime: GROUP_QUERY_STALE_TIME_MS,
            gcTime: GROUP_QUERY_GC_TIME_MS,
            queryFn: async ({ signal: balSignal }) => {
              const payload = await fetchJsonOrEmptyList<{
                data: GroupBalanceResource[];
              }>("/api/group-balances/active", balSignal ?? signal);
              return Array.isArray(payload.data) ? payload.data : [];
            },
          }),
          queryClient.fetchQuery<GroupDebtResource[]>({
            queryKey: groupKeys.debts("all"),
            staleTime: GROUP_QUERY_STALE_TIME_MS,
            gcTime: GROUP_QUERY_GC_TIME_MS,
            queryFn: async ({ signal: debtSignal }) => {
              const payload = await fetchJsonOrEmptyList<{
                data: GroupDebtResource[];
              }>("/api/group-debts", debtSignal ?? signal);
              return Array.isArray(payload.data) ? payload.data : [];
            },
          }),
          queryClient.fetchQuery<GroupCycleSummaryResource[]>({
            queryKey: groupKeys.cycleSummaries("all", cycle),
            staleTime: GROUP_QUERY_STALE_TIME_MS,
            gcTime: GROUP_QUERY_GC_TIME_MS,
            queryFn: async ({ signal: sumSignal }) => {
              const payload = await fetchJsonOrEmptyList<{
                data: GroupCycleSummaryResource[];
              }>(
                `/api/group-cycle-summaries?cycleSlug=${encodedCycle}`,
                sumSignal ?? signal,
              );
              return Array.isArray(payload.data) ? payload.data : [];
            },
          }),
        ]);

      const hydrated = await Promise.all(
        groupList.map(async (group) => {
          const encodedId = encodeURIComponent(group.id);
          const isArchived = group.status === "ARCHIVED";
          const [members, settings, archivedData] = await Promise.all([
            queryClient.fetchQuery<GroupMemberResource[]>({
              queryKey: groupKeys.members(group.id),
              staleTime: GROUP_QUERY_STALE_TIME_MS,
              gcTime: GROUP_QUERY_GC_TIME_MS,
              queryFn: async ({ signal: memSignal }) => {
                const payload = await fetchJsonOrEmptyList<{
                  data: GroupMemberResource[];
                }>(
                  `/api/group-members?groupId=${encodedId}`,
                  memSignal ?? signal,
                );
                return Array.isArray(payload.data) ? payload.data : [];
              },
            }),
            queryClient.fetchQuery<GroupSettingResource | null>({
              queryKey: groupKeys.settings(group.id),
              staleTime: GROUP_QUERY_STALE_TIME_MS,
              gcTime: GROUP_QUERY_GC_TIME_MS,
              queryFn: async ({ signal: setSignal }) => {
                const payload = await fetchJsonOrNull<{
                  data?: GroupSettingResource | null;
                }>(`/api/groups/${encodedId}/settings`, setSignal ?? signal);
                return payload?.data ?? null;
              },
            }),
            isArchived
              ? Promise.all([
                  queryClient.fetchQuery<GroupBalanceResource[]>({
                    queryKey: groupKeys.balances(group.id),
                    staleTime: GROUP_QUERY_STALE_TIME_MS,
                    gcTime: GROUP_QUERY_GC_TIME_MS,
                    queryFn: async ({ signal: balSignal }) => {
                      const payload = await fetchJsonOrEmptyList<{
                        data: GroupBalanceResource[];
                      }>(
                        `/api/groups/${encodedId}/balances`,
                        balSignal ?? signal,
                      );
                      return Array.isArray(payload.data) ? payload.data : [];
                    },
                  }),
                  queryClient.fetchQuery<GroupDebtResource[]>({
                    queryKey: groupKeys.debts(group.id),
                    staleTime: GROUP_QUERY_STALE_TIME_MS,
                    gcTime: GROUP_QUERY_GC_TIME_MS,
                    queryFn: async ({ signal: debtSignal }) => {
                      const payload = await fetchJsonOrEmptyList<{
                        data: GroupDebtResource[];
                      }>(`/api/groups/${encodedId}/debts`, debtSignal ?? signal);
                      return Array.isArray(payload.data) ? payload.data : [];
                    },
                  }),
                  queryClient.fetchQuery<GroupCycleSummaryResource[]>({
                    queryKey: groupKeys.cycleSummaries(group.id, cycle),
                    staleTime: GROUP_QUERY_STALE_TIME_MS,
                    gcTime: GROUP_QUERY_GC_TIME_MS,
                    queryFn: async ({ signal: sumSignal }) => {
                      const payload = await fetchJsonOrEmptyList<{
                        data: GroupCycleSummaryResource[];
                      }>(
                        `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodedCycle}`,
                        sumSignal ?? signal,
                      );
                      return Array.isArray(payload.data) ? payload.data : [];
                    },
                  }),
                ])
              : Promise.resolve(null),
          ]);

          return composeSplitGroupViewModel({
            group,
            members: Array.isArray(members) ? members : [],
            balances: archivedData
              ? archivedData[0]
              : allActiveBalances.filter((b) => b.groupId === group.id),
            debts: archivedData
              ? archivedData[1]
              : allActiveDebts.filter((d) => d.groupId === group.id),
            cycleSummaries: archivedData
              ? archivedData[2]
              : allActiveSummaries.filter((s) => s.groupId === group.id),
            settings,
            currentUserId,
          });
        }),
      );

      return {
        cycleSlug: cycle,
        activeGroups: hydrated.filter((g) => g.status !== "ARCHIVED"),
        archivedGroups: hydrated.filter((g) => g.status === "ARCHIVED"),
        reminderCooldowns: reminders,
      };
    },
  });

  const reload = React.useCallback(() => {
    forceListRefetchRef.current = true;
    if (!hasManualReload && cycle === initialCycleSlug) {
      setHasManualReload(true);
    }
    void invalidateGroupDomain(queryClient, {
      cycle,
      userId: currentUserId ?? undefined,
      scope: "all",
    });
  }, [
    currentUserId,
    cycle,
    hasManualReload,
    initialCycleSlug,
    queryClient,
  ]);

  const refreshError = groupsQuery.error
    ? groupsQuery.error instanceof Error
      ? groupsQuery.error.message
      : "Unable to refresh split groups."
    : null;

  return {
    serverData: groupsQuery.data ?? null,
    refreshError,
    reload,
    queryKey,
  };
}
