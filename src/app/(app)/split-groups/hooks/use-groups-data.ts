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
import { fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";

const GROUPS_DATA_STALE_TIME_MS = 30 * 1000;

type SplitGroupsServerData = {
  cycleSlug: string;
  activeGroups: Array<
    ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    }
  >;
  archivedGroups: Array<
    ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    }
  >;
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

  const shouldFetch = cycle !== initialCycleSlug || hasManualReload;
  const queryKey = React.useMemo(
    () => ["split-groups-data", cycle, currentUserId ?? ""] as const,
    [cycle, currentUserId],
  );

  const groupsQuery = useQuery<SplitGroupsServerData>({
    queryKey,
    enabled: shouldFetch,
    staleTime: GROUPS_DATA_STALE_TIME_MS,
    queryFn: async ({ signal }) => {
      const [groupsPayload, remindersPayload] = await Promise.all([
        fetchJsonOrEmptyList<{ data: GroupResource[] }>("/api/groups", signal),
        fetchJsonOrEmptyList<{ data: ReminderCooldownResource[] }>(
          "/api/reminders",
          signal,
        ),
      ]);

      const groups = Array.isArray(groupsPayload.data)
        ? groupsPayload.data
        : [];
      const reminders = Array.isArray(remindersPayload.data)
        ? remindersPayload.data
        : [];

      const encodedCycle = encodeURIComponent(cycle);
      const [
        activeBalancesPayload,
        activeDebtsPayload,
        activeSummariesPayload,
      ] = await Promise.all([
        fetchJsonOrEmptyList<{ data: GroupBalanceResource[] }>(
          "/api/group-balances/active",
          signal,
        ),
        fetchJsonOrEmptyList<{ data: GroupDebtResource[] }>(
          "/api/group-debts",
          signal,
        ),
        fetchJsonOrEmptyList<{ data: GroupCycleSummaryResource[] }>(
          `/api/group-cycle-summaries?cycleSlug=${encodedCycle}`,
          signal,
        ),
      ]);

      const allActiveBalances = Array.isArray(activeBalancesPayload.data)
        ? activeBalancesPayload.data
        : [];
      const allActiveDebts = Array.isArray(activeDebtsPayload.data)
        ? activeDebtsPayload.data
        : [];
      const allActiveSummaries = Array.isArray(activeSummariesPayload.data)
        ? activeSummariesPayload.data
        : [];

      const hydrated = await Promise.all(
        groups.map(async (group) => {
          const encodedId = encodeURIComponent(group.id);
          const isArchived = group.status === "ARCHIVED";
          const [membersPayload, settingsPayload, archivedData] =
            await Promise.all([
              fetchJsonOrEmptyList<{ data: GroupMemberResource[] }>(
                `/api/group-members?groupId=${encodedId}`,
                signal,
              ),
              fetchJsonOrNull<{ data?: GroupSettingResource | null }>(
                `/api/groups/${encodedId}/settings`,
                signal,
              ),
              isArchived
                ? Promise.all([
                    fetchJsonOrEmptyList<{ data: GroupBalanceResource[] }>(
                      `/api/groups/${encodedId}/balances`,
                      signal,
                    ),
                    fetchJsonOrEmptyList<{ data: GroupDebtResource[] }>(
                      `/api/groups/${encodedId}/debts`,
                      signal,
                    ),
                    fetchJsonOrEmptyList<{
                      data: GroupCycleSummaryResource[];
                    }>(
                      `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodedCycle}`,
                      signal,
                    ),
                  ])
                : Promise.resolve(null),
            ]);

          return composeSplitGroupViewModel({
            group,
            members: Array.isArray(membersPayload.data)
              ? membersPayload.data
              : [],
            balances: archivedData
              ? Array.isArray(archivedData[0].data)
                ? archivedData[0].data
                : []
              : allActiveBalances.filter((b) => b.groupId === group.id),
            debts: archivedData
              ? Array.isArray(archivedData[1].data)
                ? archivedData[1].data
                : []
              : allActiveDebts.filter((d) => d.groupId === group.id),
            cycleSummaries: archivedData
              ? Array.isArray(archivedData[2].data)
                ? archivedData[2].data
                : []
              : allActiveSummaries.filter((s) => s.groupId === group.id),
            settings: settingsPayload?.data ?? null,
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
    if (!hasManualReload && cycle === initialCycleSlug) {
      setHasManualReload(true);
      return;
    }
    void queryClient.invalidateQueries({ queryKey });
  }, [cycle, hasManualReload, initialCycleSlug, queryClient, queryKey]);

  const refreshError = groupsQuery.error
    ? groupsQuery.error instanceof Error
      ? groupsQuery.error.message
      : "Unable to refresh split groups."
    : null;

  return {
    serverData: shouldFetch ? (groupsQuery.data ?? null) : null,
    refreshError,
    reload,
  };
}
