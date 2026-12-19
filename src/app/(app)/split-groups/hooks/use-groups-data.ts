"use client";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupSettingResource } from "@/dto/group-settings";
import type { GroupResource } from "@/dto/groups";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import { fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";

export function useGroupsData({
  cycle,
  initialCycleSlug,
  currentUserId,
}: {
  cycle: string;
  initialCycleSlug: string;
  currentUserId?: string | null;
}) {
  const [serverData, setServerData] = React.useState<{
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
  } | null>(null);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [reloadTick, setReloadTick] = React.useState(0);

  const reload = React.useCallback(() => {
    setReloadTick((prev) => prev + 1);
  }, []);

  React.useEffect(() => {
    if (cycle === initialCycleSlug && reloadTick === 0) {
      return;
    }
    const controller = new AbortController();

    void (async () => {
      try {
        setRefreshError(null);
        const [groupsPayload, remindersPayload] = await Promise.all([
          fetchJsonOrEmptyList<{ data: GroupResource[] }>(
            "/api/groups",
            controller.signal,
          ),
          fetchJsonOrEmptyList<{ data: ReminderCooldownResource[] }>(
            "/api/reminders",
            controller.signal,
          ),
        ]);

        if (controller.signal.aborted) return;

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
            controller.signal,
          ),
          fetchJsonOrEmptyList<{ data: GroupDebtResource[] }>(
            "/api/group-debts",
            controller.signal,
          ),
          fetchJsonOrEmptyList<{ data: GroupCycleSummaryResource[] }>(
            `/api/group-cycle-summaries?cycleSlug=${encodedCycle}`,
            controller.signal,
          ),
        ]);

        if (controller.signal.aborted) return;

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
                  controller.signal,
                ),
                fetchJsonOrNull<{ data?: GroupSettingResource | null }>(
                  `/api/groups/${encodedId}/settings`,
                  controller.signal,
                ),
                isArchived
                  ? Promise.all([
                      fetchJsonOrEmptyList<{ data: GroupBalanceResource[] }>(
                        `/api/groups/${encodedId}/balances`,
                        controller.signal,
                      ),
                      fetchJsonOrEmptyList<{ data: GroupDebtResource[] }>(
                        `/api/groups/${encodedId}/debts`,
                        controller.signal,
                      ),
                      fetchJsonOrEmptyList<{
                        data: GroupCycleSummaryResource[];
                      }>(
                        `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodedCycle}`,
                        controller.signal,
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

        if (controller.signal.aborted) return;

        setServerData({
          cycleSlug: cycle,
          activeGroups: hydrated.filter((g) => g.status !== "ARCHIVED"),
          archivedGroups: hydrated.filter((g) => g.status === "ARCHIVED"),
          reminderCooldowns: reminders,
        });
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof Error
            ? err.message
            : "Unable to refresh split groups.";
        setRefreshError(message);
      }
    })();

    return () => {
      controller.abort();
    };
  }, [cycle, currentUserId, initialCycleSlug, reloadTick]);

  return {
    serverData,
    refreshError,
    reload,
  };
}
