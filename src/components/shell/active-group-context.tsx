"use client";

import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import {
  GroupStateProvider,
  useGroupState,
} from "@/components/shared/group-state-provider";
import { useGroupsListQuery } from "@/components/shared/hooks/use-group-queries";
import {
  getOnlineServerSnapshot,
  getOnlineSnapshot,
  getSidebarCollapsedServerSnapshot,
  getSidebarCollapsedSnapshot,
  SIDEBAR_COLLAPSED_STORAGE_KEY,
  subscribeOnlineStatus,
  subscribeSidebarCollapsed,
  writeSidebarCollapsed,
} from "./utils/shell-storage";
import type { NotificationResource } from "@/dto/notifications";
import { useShellNotifications } from "./hooks/use-shell-notifications";
import { useShellRealtime } from "./hooks/use-shell-realtime";
import { useShellUrlState } from "./hooks/use-shell-url-state";

export { SIDEBAR_COLLAPSED_STORAGE_KEY };

const getNoopSnapshot = () => 0;

function createSplitCountStore(resetKey?: unknown) {
  void resetKey;
  let snapshot: Record<string, number> = {};
  const emptySnapshot: Record<string, number> = {};
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => emptySnapshot,
    subscribe: (onStoreChange: () => void) => {
      if (typeof window === "undefined") {
        return () => {};
      }
      const handleExpenseCreated = (event: Event) => {
        const detail = (
          event as CustomEvent<{
            groupId?: string | null;
            group_id?: string | null;
          }>
        ).detail;
        const gid = detail?.groupId ?? detail?.group_id;
        if (!gid) return;
        snapshot = { ...snapshot, [gid]: (snapshot[gid] ?? 0) + 1 };
        onStoreChange();
      };
      window.addEventListener(
        "ledgersplit:expense-created",
        handleExpenseCreated,
      );
      return () =>
        window.removeEventListener(
          "ledgersplit:expense-created",
          handleExpenseCreated,
        );
    },
  };
}

export interface ActiveGroupContextValue {
  pathname: string;
  groups: Array<
    ReturnType<typeof composeShellState>["groups"][number] & {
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
    }
  >;
  archivedGroupIds: string[];
  activeGroupCount: number;
  activeGroupId: string;
  activeGroup: ActiveGroupContextValue["groups"][number] | null;
  cycle: string;
  user:
    | (NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      })
    | null;
  updateReceiptStorageUsedBytes: (usedBytes: number) => void;
  updateUserPreferences: (
    patch: Partial<NonNullable<ActiveGroupContextValue["user"]>>,
  ) => void;
  updateGroupPreferences: (
    groupId: string,
    patch: Partial<ActiveGroupContextValue["groups"][number]>,
  ) => void;
  notifications: Array<
    Pick<
      NotificationResource,
      "id" | "title" | "description" | "timestamp" | "unread"
    > &
      Partial<
        Pick<
          NotificationResource,
          "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency"
        >
      >
  >;
  unreadNotificationCount: number;
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  setActiveGroup: (groupId: string) => void;
  upsertGroup: (
    group: ActiveGroupContextValue["groups"][number],
    options?: { activate?: boolean },
  ) => void;
  setCycle: (cycle: string) => void;
  stepCycle: (deltaMonths: number) => void;
  buildNavHref: (
    targetPathname: string,
    extraParams?: Record<string, string | null | undefined>,
  ) => string;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  mobileDrawerOpen: boolean;
  setMobileDrawerOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  addExpenseOpen: boolean;
  openAddExpense: () => void;
  closeAddExpense: () => void;
}

const ActiveGroupContext = React.createContext<ActiveGroupContextValue | null>(
  null,
);

export interface ActiveGroupProviderProps {
  groups: ActiveGroupContextValue["groups"][number][];
  user?: NonNullable<ActiveGroupContextValue["user"]> | null;
  initialGroupId?: string;
  initialCycle?: string;
  initialNotifications?: ActiveGroupContextValue["notifications"][number][];
  onAddExpense?: () => void;
  children: React.ReactNode;
}

interface ActiveGroupProviderInnerProps {
  initialGroups: ActiveGroupContextValue["groups"][number][];
  urlState: ReturnType<typeof useShellUrlState>;
  user: NonNullable<ActiveGroupContextValue["user"]> | null;
  initialNotifications: ActiveGroupContextValue["notifications"][number][];
  onAddExpense?: () => void;
  children: React.ReactNode;
}

function ActiveGroupProviderInner({
  initialGroups,
  urlState,
  user,
  initialNotifications,
  onAddExpense,
  children,
}: ActiveGroupProviderInnerProps) {
  const groupState = useGroupState();
  const upsertGroupInCacheRef = React.useRef(groupState.upsertGroupInCache);

  const subscribeUpsertRef = React.useCallback(() => {
    upsertGroupInCacheRef.current = groupState.upsertGroupInCache;
    return () => {};
  }, [groupState.upsertGroupInCache]);

  React.useSyncExternalStore(
    subscribeUpsertRef,
    getNoopSnapshot,
    getNoopSnapshot,
  );

  const subscribeGroupCreatedEvent = React.useCallback(() => {
    if (typeof window === "undefined") {
      return () => {};
    }
    const handleGroupCreated = (event: Event) => {
      const created = (
        event as CustomEvent<ActiveGroupContextValue["groups"][number]>
      ).detail;
      if (!created?.id) return;
      upsertGroupInCacheRef.current(created);
    };
    window.addEventListener("ledgersplit:group-created", handleGroupCreated);
    return () =>
      window.removeEventListener(
        "ledgersplit:group-created",
        handleGroupCreated,
      );
  }, []);

  React.useSyncExternalStore(
    subscribeGroupCreatedEvent,
    getNoopSnapshot,
    getNoopSnapshot,
  );

  const splitCountStore = React.useMemo(
    () => createSplitCountStore(initialGroups),
    [initialGroups],
  );

  const splitCountDeltas = React.useSyncExternalStore(
    splitCountStore.subscribe,
    splitCountStore.getSnapshot,
    splitCountStore.getServerSnapshot,
  );

  const archivedGroupIds = groupState.archivedGroupIds;

  const nonArchivedGroups = React.useMemo<
    ActiveGroupContextValue["groups"][number][]
  >(() => {
    return groupState.activeGroups.map((group) => {
      const delta = splitCountDeltas[group.id] ?? 0;
      const baseCount = group.activeSplitCount ?? 0;
      return {
        ...(group as ActiveGroupContextValue["groups"][number]),
        activeSplitCount: Math.max(0, baseCount + delta),
      };
    });
  }, [groupState.activeGroups, splitCountDeltas]);

  const activeGroup = React.useMemo(
    () =>
      nonArchivedGroups.find((g) => g.id === urlState.activeGroupId) ?? null,
    [nonArchivedGroups, urlState.activeGroupId],
  );

  const upsertGroup = React.useCallback(
    (
      group: ActiveGroupContextValue["groups"][number],
      options?: { activate?: boolean },
    ) => {
      groupState.upsertGroupInCache(group);
      if (options?.activate && group.status !== "ARCHIVED") {
        urlState.activateGroupInUrl(group.id);
      }
    },
    [groupState, urlState],
  );

  const updateGroupPreferences = React.useCallback(
    (
      groupId: string,
      patch: Partial<ActiveGroupContextValue["groups"][number]>,
    ) => {
      if (!groupId) return;
      groupState.mergeGroupPatch(groupId, patch);
    },
    [groupState],
  );

  const sidebarCollapsed = React.useSyncExternalStore(
    subscribeSidebarCollapsed,
    getSidebarCollapsedSnapshot,
    getSidebarCollapsedServerSnapshot,
  );
  const setSidebarCollapsed = React.useCallback(
    (next: boolean) => writeSidebarCollapsed(next),
    [],
  );
  const toggleSidebarCollapsed = React.useCallback(
    () => writeSidebarCollapsed(!getSidebarCollapsedSnapshot()),
    [],
  );
  const isOnline = React.useSyncExternalStore(
    subscribeOnlineStatus,
    getOnlineSnapshot,
    getOnlineServerSnapshot,
  );

  const [mobileDrawerOpen, setMobileDrawerOpen] = React.useState(false);
  const [searchOpen, setSearchOpen] = React.useState(false);
  const [addExpenseOpen, setAddExpenseOpen] = React.useState(false);
  const [userStorageOverride, setUserStorageOverride] = React.useState<{
    userId: string;
    baseBytes: number | undefined;
    overrideBytes: number;
  } | null>(null);
  const [userPrefOverride, setUserPrefOverride] = React.useState<{
    userId: string;
    patch: Partial<NonNullable<ActiveGroupContextValue["user"]>>;
  } | null>(null);

  const notifState = useShellNotifications(initialNotifications);

  useShellRealtime({
    activeGroupId: urlState.activeGroupId,
    isOnline,
    userId: user?.id,
    onRefresh: urlState.refreshRouter,
    onNotificationsSynced: notifState.setRealtimeAddedNotifications,
  });

  const effectiveUser = React.useMemo<NonNullable<
    ActiveGroupContextValue["user"]
  > | null>(() => {
    if (!user) return null;
    let nextUser = user;
    if (userPrefOverride && userPrefOverride.userId === user.id) {
      nextUser = { ...nextUser, ...userPrefOverride.patch };
    }
    if (
      userStorageOverride &&
      userStorageOverride.userId === user.id &&
      userStorageOverride.baseBytes === user.receiptStorageUsedBytes
    ) {
      nextUser = {
        ...nextUser,
        receiptStorageUsedBytes: userStorageOverride.overrideBytes,
      };
    }
    return nextUser;
  }, [user, userPrefOverride, userStorageOverride]);

  const updateReceiptStorageUsedBytes = React.useCallback(
    (usedBytes: number) => {
      if (!user || !Number.isFinite(usedBytes) || usedBytes < 0) return;
      setUserStorageOverride({
        userId: user.id,
        baseBytes: user.receiptStorageUsedBytes,
        overrideBytes: Math.trunc(usedBytes),
      });
    },
    [user],
  );

  const updateUserPreferences = React.useCallback(
    (patch: Partial<NonNullable<ActiveGroupContextValue["user"]>>) => {
      if (!user) return;
      setUserPrefOverride((prev) => ({
        userId: user.id,
        patch:
          prev && prev.userId === user.id ? { ...prev.patch, ...patch } : patch,
      }));
    },
    [user],
  );

  const openAddExpense = React.useCallback(() => {
    if (onAddExpense) {
      onAddExpense();
      return;
    }
    setAddExpenseOpen(true);
  }, [onAddExpense]);
  const closeAddExpense = React.useCallback(() => setAddExpenseOpen(false), []);

  const value = React.useMemo(
    () => ({
      pathname: urlState.pathname,
      groups: nonArchivedGroups,
      archivedGroupIds,
      activeGroupCount: nonArchivedGroups.length,
      activeGroupId: urlState.activeGroupId,
      activeGroup,
      cycle: urlState.cycle,
      user: effectiveUser,
      updateReceiptStorageUsedBytes,
      updateUserPreferences,
      updateGroupPreferences,
      notifications: notifState.notifications,
      unreadNotificationCount: notifState.unreadNotificationCount,
      markNotificationRead: notifState.markNotificationRead,
      markAllNotificationsRead: notifState.markAllNotificationsRead,
      setActiveGroup: urlState.setActiveGroup,
      upsertGroup,
      setCycle: urlState.setCycle,
      stepCycle: urlState.stepCycle,
      buildNavHref: urlState.buildNavHref,
      sidebarCollapsed,
      setSidebarCollapsed,
      toggleSidebarCollapsed,
      mobileDrawerOpen,
      setMobileDrawerOpen,
      searchOpen,
      setSearchOpen,
      addExpenseOpen,
      openAddExpense,
      closeAddExpense,
    }),
    [
      activeGroup,
      addExpenseOpen,
      archivedGroupIds,
      closeAddExpense,
      effectiveUser,
      mobileDrawerOpen,
      nonArchivedGroups,
      notifState,
      openAddExpense,
      searchOpen,
      setSidebarCollapsed,
      sidebarCollapsed,
      toggleSidebarCollapsed,
      updateGroupPreferences,
      updateReceiptStorageUsedBytes,
      updateUserPreferences,
      upsertGroup,
      urlState,
    ],
  );

  return (
    <ActiveGroupContext.Provider value={value}>
      {children}
    </ActiveGroupContext.Provider>
  );
}

export function ActiveGroupProvider({
  groups,
  user = null,
  initialGroupId,
  initialCycle,
  initialNotifications = [],
  onAddExpense,
  children,
}: ActiveGroupProviderProps) {
  const userId = user?.id ?? "anonymous";
  const listQuery = useGroupsListQuery(groups, userId);

  const availableIds = React.useMemo(() => {
    const cachedGroups = listQuery.data ?? groups ?? [];
    return cachedGroups
      .filter((group) => group.status !== "ARCHIVED")
      .map((group) => group.id);
  }, [groups, listQuery.data]);

  const urlState = useShellUrlState({
    availableIds,
    initialGroupId,
    initialCycle,
  });

  return (
    <GroupStateProvider
      initialGroups={groups}
      userId={userId}
      activeGroupId={urlState.activeGroupId}
      onActiveGroupChange={urlState.setActiveGroup}
    >
      <ActiveGroupProviderInner
        initialGroups={groups}
        urlState={urlState}
        user={user}
        initialNotifications={initialNotifications}
        onAddExpense={onAddExpense}
      >
        {children}
      </ActiveGroupProviderInner>
    </GroupStateProvider>
  );
}

export function useActiveGroup() {
  const ctx = React.useContext(ActiveGroupContext);
  if (!ctx) {
    throw new Error("useActiveGroup must be used within ActiveGroupProvider");
  }
  return ctx;
}

export function useOptionalActiveGroup() {
  return React.useContext(ActiveGroupContext);
}
