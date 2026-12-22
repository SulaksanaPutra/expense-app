"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOptionalGroupState } from "@/components/shared/group-state-provider";
import { subscribeHelperMutatedEvent } from "@/components/shell/utils/ai-helper-events";
import { useGroupsData } from "./use-groups-data";

export function useGroupsState({
  initialData,
  cycle,
  activeGroupId,
  currentUserId,
  inspectedArchivedId,
}: {
  initialData: {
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
    cycleSlug: string;
    reminderCooldowns: ReminderCooldownResource[];
    defaultCurrency?: string;
    loadError: string | null;
  };
  cycle: string;
  activeGroupId: string | null;
  currentUserId?: string;
  inspectedArchivedId: string | null;
}) {
  const queryClient = useQueryClient();
  const groupState = useOptionalGroupState();

  const { serverData, isLoading, isFetching, refreshError, reload, queryKey } =
    useGroupsData({
      cycle,
      initialCycleSlug: initialData.cycleSlug,
      currentUserId,
    });

  const subscribeHelperMutation = React.useCallback(
    () =>
      subscribeHelperMutatedEvent(() => {
        reload();
      }),
    [reload],
  );
  React.useSyncExternalStore(
    subscribeHelperMutation,
    () => 0,
    () => 0,
  );

  const matchesInitialCycle = cycle === initialData.cycleSlug;
  const effectiveActiveSource = React.useMemo(
    () =>
      serverData && serverData.cycleSlug === cycle
        ? serverData.activeGroups
        : matchesInitialCycle
          ? initialData.activeGroups
          : [],
    [cycle, initialData.activeGroups, matchesInitialCycle, serverData],
  );
  const effectiveArchivedSource = React.useMemo(
    () =>
      serverData && serverData.cycleSlug === cycle
        ? serverData.archivedGroups
        : matchesInitialCycle
          ? initialData.archivedGroups
          : [],
    [cycle, initialData.archivedGroups, matchesInitialCycle, serverData],
  );
  const effectiveCooldownsSource = React.useMemo(
    () =>
      serverData && serverData.cycleSlug === cycle
        ? serverData.reminderCooldowns
        : matchesInitialCycle
          ? initialData.reminderCooldowns
          : [],
    [cycle, initialData.reminderCooldowns, matchesInitialCycle, serverData],
  );

  const getBaseCacheData = React.useCallback(
    (
      prev:
        NonNullable<ReturnType<typeof useGroupsData>["serverData"]> | undefined,
    ): NonNullable<ReturnType<typeof useGroupsData>["serverData"]> => {
      if (prev && prev.cycleSlug === cycle) {
        return prev;
      }
      return {
        cycleSlug: cycle,
        activeGroups: effectiveActiveSource,
        archivedGroups: effectiveArchivedSource,
        reminderCooldowns: effectiveCooldownsSource,
      };
    },
    [
      cycle,
      effectiveActiveSource,
      effectiveArchivedSource,
      effectiveCooldownsSource,
    ],
  );

  const partitionGroups = React.useCallback(
    (
      groups: NonNullable<
        ReturnType<typeof useGroupsData>["serverData"]
      >["activeGroups"][number][],
      base: NonNullable<ReturnType<typeof useGroupsData>["serverData"]>,
    ): NonNullable<ReturnType<typeof useGroupsData>["serverData"]> => ({
      ...base,
      cycleSlug: cycle,
      activeGroups: groups.filter((g) => g.status !== "ARCHIVED"),
      archivedGroups: groups.filter((g) => g.status === "ARCHIVED"),
    }),
    [cycle],
  );

  const setCreatedGroups = React.useCallback<
    React.Dispatch<
      React.SetStateAction<
        NonNullable<
          ReturnType<typeof useGroupsData>["serverData"]
        >["activeGroups"][number][]
      >
    >
  >(
    (updater) => {
      queryClient.setQueryData<
        NonNullable<ReturnType<typeof useGroupsData>["serverData"]>
      >(queryKey, (prev) => {
        const base = getBaseCacheData(prev);
        const existing = [...base.activeGroups, ...base.archivedGroups];
        const nextPending =
          typeof updater === "function" ? updater([]) : updater;
        const incomingIds = new Set(existing.map((g) => g.id));
        const toAdd = nextPending.filter((g) => !incomingIds.has(g.id));
        if (toAdd.length === 0) return base;
        return partitionGroups([...existing, ...toAdd], base);
      });
    },
    [getBaseCacheData, partitionGroups, queryClient, queryKey],
  );

  const setDepartedGroupIds = React.useCallback<
    React.Dispatch<React.SetStateAction<string[]>>
  >(
    (updater) => {
      const nextIds = typeof updater === "function" ? updater([]) : updater;
      if (nextIds.length === 0) return;
      const departedSet = new Set(nextIds);
      queryClient.setQueryData<
        NonNullable<ReturnType<typeof useGroupsData>["serverData"]>
      >(queryKey, (prev) => {
        const base = getBaseCacheData(prev);
        const remaining = [...base.activeGroups, ...base.archivedGroups].filter(
          (g) => !departedSet.has(g.id),
        );
        return partitionGroups(remaining, base);
      });
      if (groupState) {
        for (const id of nextIds) {
          groupState.removeGroupFromCache(id);
        }
      }
    },
    [getBaseCacheData, groupState, partitionGroups, queryClient, queryKey],
  );

  const setGroupOverrides = React.useCallback<
    React.Dispatch<
      React.SetStateAction<
        Record<
          string,
          Partial<
            NonNullable<
              ReturnType<typeof useGroupsData>["serverData"]
            >["activeGroups"][number]
          >
        >
      >
    >
  >(
    (updater) => {
      queryClient.setQueryData<
        NonNullable<ReturnType<typeof useGroupsData>["serverData"]>
      >(queryKey, (prev) => {
        const base = getBaseCacheData(prev);
        const overrides = typeof updater === "function" ? updater({}) : updater;
        const overrideIds = Object.keys(overrides);
        if (overrideIds.length === 0) return base;

        const merged = [...base.activeGroups, ...base.archivedGroups].map(
          (group) => {
            const patch = overrides[group.id];
            return patch ? { ...group, ...patch } : group;
          },
        );
        return partitionGroups(merged, base);
      });
    },
    [getBaseCacheData, partitionGroups, queryClient, queryKey],
  );

  const subscribeViewCache = React.useCallback(
    (onStoreChange: () => void) =>
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" && event.type !== "removed") return;
        const eventKey = event.query.queryKey;
        if (
          eventKey.length === queryKey.length &&
          eventKey.every(
            (segment: unknown, index: number) => segment === queryKey[index],
          )
        ) {
          onStoreChange();
        }
      }),
    [queryClient, queryKey],
  );
  const getViewCacheSnapshot = React.useCallback(
    () =>
      queryClient.getQueryData<
        NonNullable<ReturnType<typeof useGroupsData>["serverData"]>
      >(queryKey),
    [queryClient, queryKey],
  );
  const cachedViewData = React.useSyncExternalStore(
    subscribeViewCache,
    getViewCacheSnapshot,
    () => undefined,
  );
  const hasCachedViewData = Boolean(
    cachedViewData && cachedViewData.cycleSlug === cycle,
  );
  const resolvedActiveSource = hasCachedViewData
    ? cachedViewData!.activeGroups
    : effectiveActiveSource;
  const resolvedArchivedSource = hasCachedViewData
    ? cachedViewData!.archivedGroups
    : effectiveArchivedSource;

  const allGroups = React.useMemo(() => {
    const combined = [...resolvedActiveSource, ...resolvedArchivedSource];
    if (!groupState || hasCachedViewData) return combined;

    const globalById = new Map(groupState.groups.map((g) => [g.id, g]));
    return combined.map((group) => {
      const globalGroup = globalById.get(group.id);
      if (!globalGroup) return group;
      return {
        ...group,
        name: globalGroup.name ?? group.name,
        status: globalGroup.status ?? group.status,
        groupType: globalGroup.groupType ?? group.groupType,
        category: globalGroup.category ?? group.category,
        baseCurrency: globalGroup.baseCurrency ?? group.baseCurrency,
        splitMode: globalGroup.splitMode ?? group.splitMode,
      };
    });
  }, [
    groupState,
    hasCachedViewData,
    resolvedActiveSource,
    resolvedArchivedSource,
  ]);

  const activeGroups = React.useMemo(
    () => allGroups.filter((g) => g.status !== "ARCHIVED"),
    [allGroups],
  );
  const archivedGroups = React.useMemo(
    () => allGroups.filter((g) => g.status === "ARCHIVED"),
    [allGroups],
  );

  const selectedGroup = React.useMemo(() => {
    if (inspectedArchivedId) {
      const archivedMatch = archivedGroups.find(
        (g) => g.id === inspectedArchivedId,
      );
      if (archivedMatch) return archivedMatch;
    }
    if (activeGroups.length === 0) return archivedGroups[0] ?? null;
    if (activeGroupId && activeGroupId !== "all") {
      const matched = activeGroups.find((g) => g.id === activeGroupId);
      if (matched) return matched;
    }
    return activeGroups[0];
  }, [activeGroupId, activeGroups, archivedGroups, inspectedArchivedId]);

  const simplifiedTransfers = React.useMemo<
    {
      payer: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
      recipient: ReturnType<
        typeof composeSplitGroupViewModel
      >["members"][number];
      amountCents: number;
    }[]
  >(() => {
    if (!selectedGroup) return [];
    const memberById = new Map(selectedGroup.members.map((m) => [m.userId, m]));
    const transfers: {
      payer: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
      recipient: ReturnType<
        typeof composeSplitGroupViewModel
      >["members"][number];
      amountCents: number;
    }[] = [];
    for (const debt of selectedGroup.debts) {
      const payer = memberById.get(debt.payerId);
      const recipient = memberById.get(debt.recipientId);
      if (payer && recipient) {
        transfers[transfers.length] = {
          payer,
          recipient,
          amountCents: debt.amountCents,
        };
      }
    }
    return transfers;
  }, [selectedGroup]);

  const settlementDebts = React.useMemo(
    () =>
      selectedGroup
        ? selectedGroup.debts.map((debt) => ({
            ...debt,
            groupName: selectedGroup.name,
          }))
        : [],
    [selectedGroup],
  );

  const activeMemberCount = selectedGroup
    ? selectedGroup.members.filter((m) => m.status === "ACTIVE").length
    : 0;
  const perMemberCents =
    selectedGroup && activeMemberCount > 0
      ? Math.round(selectedGroup.cycleTurnoverCents / activeMemberCount)
      : 0;

  return {
    allGroups,
    activeGroups,
    archivedGroups,
    selectedGroup,
    effectiveCooldownsSource,
    simplifiedTransfers,
    settlementDebts,
    perMemberCents,
    isLoading,
    isFetching,
    effectiveLoadError: initialData.loadError ?? refreshError,
    reload,
    setCreatedGroups,
    setDepartedGroupIds,
    setGroupOverrides,
  };
}
