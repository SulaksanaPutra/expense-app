"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { subscribeHelperMutatedEvent } from "@/components/shell/utils/ai-helper-events";
import { groupKeys, invalidateGroupDomain } from "@/utils/query-keys";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";
import type { GroupResource } from "@/dto/groups";
import type { ShellMembershipResource } from "@/dto/shell";

import { useGroupsListQuery } from "./hooks/use-group-queries";

export interface GroupStateContextValue {
  groups: Array<{
  id: string;
  name: string;
  status: GroupResource["status"];
  groupType: GroupResource["groupType"];
  baseCurrency: string;
  slug?: string;
  category?: GroupResource["category"];
  splitMode?: GroupResource["splitMode"];
  currentUserRole?: GroupResource["currentUserRole"];
  operationalBudgetCents?: number | null;
  billingCycleAnchorDay?: number;
  cycleResetDay?: number;
  tripAutoArchiveEnabled?: boolean;
  tripAutoArchiveDays?: number;
  residentialLeasePromptEnabled?: boolean;
  zeroBalanceSince?: string | null;
  leasePromptSnoozedUntil?: string | null;
  archivedAt?: string | null;
  archivedBy?: string | null;
  inviteToken?: string;
  inviteTokenVersion?: number;
  createdBy?: string | null;
  createdAt?: string;
  updatedAt?: string;
  currentUserStatus?: ShellMembershipResource["status"] | null;
  activeSplitCount?: number;
  members?: Array<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>;
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
}>;
  activeGroups: GroupStateContextValue["groups"];
  archivedGroupIds: string[];
  activeGroupId: string;
  activeGroup: GroupStateContextValue["groups"][number] | null;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  setActiveGroup: (groupId: string) => void;
  mergeGroupPatch: (groupId: string, patch: Partial<GroupStateContextValue["groups"][number]>) => void;
  upsertGroupInCache: (
    group: GroupStateContextValue["groups"][number],
    options?: { activate?: boolean },
  ) => void;
  removeGroupFromCache: (groupId: string) => void;
  invalidateGroup: (groupId?: string) => Promise<void>;
  invalidateGroupMetrics: (groupId?: string, cycle?: string) => Promise<void>;
}

const GroupStateContext = React.createContext<GroupStateContextValue | null>(
  null,
);

export interface GroupStateProviderProps {
  initialGroups: GroupStateContextValue["groups"];
  userId?: string;
  activeGroupId?: string;
  onActiveGroupChange?: (groupId: string) => void;
  children: React.ReactNode;
}

export function GroupStateProvider({
  initialGroups,
  userId = "anonymous",
  activeGroupId: controlledActiveGroupId,
  onActiveGroupChange,
  children,
}: GroupStateProviderProps) {
  const queryClient = useQueryClient();
  const listQuery = useGroupsListQuery(initialGroups, userId);

  const [internalActiveGroupId, setInternalActiveGroupId] =
    React.useState<string>(controlledActiveGroupId ?? ALL_GROUPS_VALUE);

  const activeGroupId = controlledActiveGroupId ?? internalActiveGroupId;

  const setActiveGroup = React.useCallback(
    (nextGroupId: string) => {
      const normalized = nextGroupId || ALL_GROUPS_VALUE;
      if (onActiveGroupChange) {
        onActiveGroupChange(normalized);
        return;
      }
      setInternalActiveGroupId(normalized);
    },
    [onActiveGroupChange],
  );

  const groups = React.useMemo<GroupStateContextValue["groups"]>(
    () => listQuery.data ?? initialGroups,
    [initialGroups, listQuery.data],
  );

  const activeGroups = React.useMemo<GroupStateContextValue["groups"]>(
    () => groups.filter((group) => group.status !== "ARCHIVED"),
    [groups],
  );

  const archivedGroupIds = React.useMemo<string[]>(
    () =>
      groups
        .filter((group) => group.status === "ARCHIVED")
        .map((group) => group.id),
    [groups],
  );

  const activeGroup = React.useMemo<GroupStateContextValue["groups"][number] | null>(() => {
    if (!activeGroupId || activeGroupId === ALL_GROUPS_VALUE) return null;
    return activeGroups.find((group) => group.id === activeGroupId) ?? null;
  }, [activeGroupId, activeGroups]);

  const listQueryKey = React.useMemo(() => groupKeys.list(userId), [userId]);

  const mergeGroupPatch = React.useCallback(
    (groupId: string, patch: Partial<GroupStateContextValue["groups"][number]>) => {
      if (!groupId) return;
      queryClient.setQueryData<GroupStateContextValue["groups"]>(listQueryKey, (prev) => {
        const current = prev ?? initialGroups;
        return current.map((group) =>
          group.id === groupId ? { ...group, ...patch } : group,
        );
      });
    },
    [initialGroups, listQueryKey, queryClient],
  );

  const upsertGroupInCache = React.useCallback(
    (group: GroupStateContextValue["groups"][number], options?: { activate?: boolean }) => {
      if (!group?.id) return;
      queryClient.setQueryData<GroupStateContextValue["groups"]>(listQueryKey, (prev) => {
        const current = prev ?? initialGroups;
        const idx = current.findIndex((item) => item.id === group.id);
        if (idx === -1) {
          return [...current, group];
        }
        const next = [...current];
        next[idx] = { ...current[idx], ...group };
        return next;
      });
      if (options?.activate && group.status !== "ARCHIVED") {
        setActiveGroup(group.id);
      }
    },
    [initialGroups, listQueryKey, queryClient, setActiveGroup],
  );

  const removeGroupFromCache = React.useCallback(
    (groupId: string) => {
      if (!groupId) return;
      queryClient.setQueryData<GroupStateContextValue["groups"]>(listQueryKey, (prev) => {
        const current = prev ?? initialGroups;
        return current.filter((group) => group.id !== groupId);
      });
      if (activeGroupId === groupId) {
        setActiveGroup(ALL_GROUPS_VALUE);
      }
    },
    [activeGroupId, initialGroups, listQueryKey, queryClient, setActiveGroup],
  );

  const invalidateGroup = React.useCallback(
    (groupId?: string) =>
      invalidateGroupDomain(queryClient, {
        groupId,
        userId,
        scope: "all",
      }),
    [queryClient, userId],
  );

  const invalidateGroupMetrics = React.useCallback(
    (groupId?: string, cycle?: string) =>
      invalidateGroupDomain(queryClient, {
        groupId,
        cycle,
        userId,
        scope: "metrics",
      }),
    [queryClient, userId],
  );

  React.useEffect(() => {
    return subscribeHelperMutatedEvent(() => {
      void invalidateGroupDomain(queryClient, {
        userId,
        scope: "all",
      });
    });
  }, [queryClient, userId]);

  const value = React.useMemo<GroupStateContextValue>(
    () => ({
      groups,
      activeGroups,
      archivedGroupIds,
      activeGroupId,
      activeGroup,
      isLoading: listQuery.isLoading,
      isFetching: listQuery.isFetching,
      error: listQuery.error ?? null,
      setActiveGroup,
      mergeGroupPatch,
      upsertGroupInCache,
      removeGroupFromCache,
      invalidateGroup,
      invalidateGroupMetrics,
    }),
    [
      activeGroup,
      activeGroupId,
      activeGroups,
      archivedGroupIds,
      groups,
      invalidateGroup,
      invalidateGroupMetrics,
      listQuery.error,
      listQuery.isFetching,
      listQuery.isLoading,
      mergeGroupPatch,
      removeGroupFromCache,
      setActiveGroup,
      upsertGroupInCache,
    ],
  );

  return (
    <GroupStateContext.Provider value={value}>
      {children}
    </GroupStateContext.Provider>
  );
}

export function useGroupState(): GroupStateContextValue {
  const ctx = React.useContext(GroupStateContext);
  if (!ctx) {
    throw new Error("useGroupState must be used within GroupStateProvider");
  }
  return ctx;
}

export function useOptionalGroupState(): GroupStateContextValue | null {
  return React.useContext(GroupStateContext);
}
