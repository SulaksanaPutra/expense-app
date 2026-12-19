"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { groupKeys, invalidateGroupDomain } from "@/lib/query/group-keys";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";
import {
  useGroupsListQuery,
  type GroupWithMeta,
} from "./hooks/use-group-queries";

export interface GroupStateContextValue {
  groups: GroupWithMeta[];
  activeGroups: GroupWithMeta[];
  archivedGroupIds: string[];
  activeGroupId: string;
  activeGroup: GroupWithMeta | null;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  setActiveGroup: (groupId: string) => void;
  mergeGroupPatch: (groupId: string, patch: Partial<GroupWithMeta>) => void;
  upsertGroupInCache: (
    group: GroupWithMeta,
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
  initialGroups: GroupWithMeta[];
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

  const groups = React.useMemo<GroupWithMeta[]>(
    () => listQuery.data ?? initialGroups,
    [initialGroups, listQuery.data],
  );

  const activeGroups = React.useMemo<GroupWithMeta[]>(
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

  const activeGroup = React.useMemo<GroupWithMeta | null>(() => {
    if (!activeGroupId || activeGroupId === ALL_GROUPS_VALUE) return null;
    return activeGroups.find((group) => group.id === activeGroupId) ?? null;
  }, [activeGroupId, activeGroups]);

  const listQueryKey = React.useMemo(() => groupKeys.list(userId), [userId]);

  const mergeGroupPatch = React.useCallback(
    (groupId: string, patch: Partial<GroupWithMeta>) => {
      if (!groupId) return;
      queryClient.setQueryData<GroupWithMeta[]>(listQueryKey, (prev) => {
        const current = prev ?? initialGroups;
        return current.map((group) =>
          group.id === groupId ? { ...group, ...patch } : group,
        );
      });
    },
    [initialGroups, listQueryKey, queryClient],
  );

  const upsertGroupInCache = React.useCallback(
    (group: GroupWithMeta, options?: { activate?: boolean }) => {
      if (!group?.id) return;
      queryClient.setQueryData<GroupWithMeta[]>(listQueryKey, (prev) => {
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
      queryClient.setQueryData<GroupWithMeta[]>(listQueryKey, (prev) => {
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
