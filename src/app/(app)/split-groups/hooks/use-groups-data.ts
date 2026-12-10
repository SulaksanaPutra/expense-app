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

async function parseJsonSafe<T>(res: Response, url: string): Promise<T | null> {
  try {
    return (await res.json()) as T;
  } catch (err) {
    console.warn(`Failed to parse JSON response from ${url}:`, err);
    return null;
  }
}

async function fetchJsonData<T>(
  url: string,
  signal: AbortSignal,
  optional = false,
): Promise<T | null> {
  const res = await fetch(url, { signal });
  if (optional && res.status === 404) {
    return null;
  }
  if (!res.ok) {
    const body = await parseJsonSafe<{ error?: string }>(res, url);
    throw new Error(body?.error || `Request failed (${res.status}) for ${url}`);
  }
  const payload = await parseJsonSafe<{ data?: T }>(res, url);
  return payload?.data ?? null;
}

export function useGroupsData({
  cycle,
  initialCycleSlug,
  currentUserId,
}: {
  cycle: string;
  initialCycleSlug: string;
  currentUserId?: string | null;
}) {
  const [serverData, setServerData] =
    React.useState<{ cycleSlug: string; activeGroups: Array<(ReturnType<typeof composeSplitGroupViewModel> & { isCurrentCycleClosed?: boolean; auditLogs?: GroupAuditLogResource[] })>; archivedGroups: Array<(ReturnType<typeof composeSplitGroupViewModel> & { isCurrentCycleClosed?: boolean; auditLogs?: GroupAuditLogResource[] })>; reminderCooldowns: ReminderCooldownResource[] } | null>(null);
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
        const [groups, reminders] = await Promise.all([
          fetchJsonData<GroupResource[]>("/api/groups", controller.signal),
          fetchJsonData<ReminderCooldownResource[]>(
            "/api/reminders",
            controller.signal,
          ),
        ]);

        if (controller.signal.aborted || !Array.isArray(groups)) return;

        const hydrated = await Promise.all(
          groups.map(async (group) => {
            const encodedId = encodeURIComponent(group.id);
            const encodedCycle = encodeURIComponent(cycle);
            const [members, balances, debts, cycleSummaries, settings] =
              await Promise.all([
                fetchJsonData<GroupMemberResource[]>(
                  `/api/group-members?groupId=${encodedId}`,
                  controller.signal,
                ),
                fetchJsonData<GroupBalanceResource[]>(
                  `/api/groups/${encodedId}/balances`,
                  controller.signal,
                ),
                fetchJsonData<GroupDebtResource[]>(
                  `/api/groups/${encodedId}/debts`,
                  controller.signal,
                ),
                fetchJsonData<GroupCycleSummaryResource[]>(
                  `/api/groups/${encodedId}/cycle-summaries?cycleSlug=${encodedCycle}`,
                  controller.signal,
                ),
                fetchJsonData<GroupSettingResource>(
                  `/api/groups/${encodedId}/settings`,
                  controller.signal,
                  true,
                ),
              ]);

            return composeSplitGroupViewModel({
              group,
              members: members ?? [],
              balances: balances ?? [],
              debts: debts ?? [],
              cycleSummaries: cycleSummaries ?? [],
              settings,
              currentUserId,
            });
          }),
        );

        if (controller.signal.aborted) return;

        setServerData({
          cycleSlug: cycle,
          activeGroups: hydrated.filter((g) => g.status !== "ARCHIVED"),
          archivedGroups: hydrated.filter((g) => g.status === "ARCHIVED"),
          reminderCooldowns: Array.isArray(reminders) ? reminders : [],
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
