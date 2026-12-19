"use client";

import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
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

function createSplitCountStore() {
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

type ShellGroupItem = ReturnType<typeof composeShellState>["groups"][number] & {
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
};

function createGroupCreatedStore() {
  let snapshot: ShellGroupItem[] = [];
  const emptySnapshot: ShellGroupItem[] = [];
  return {
    getSnapshot: () => snapshot,
    getServerSnapshot: () => emptySnapshot,
    subscribe: (onStoreChange: () => void) => {
      if (typeof window === "undefined") {
        return () => {};
      }
      const handleGroupCreated = (event: Event) => {
        const created = (event as CustomEvent<ShellGroupItem>).detail;
        if (!created?.id) return;
        if (snapshot.some((item) => item.id === created.id)) return;
        snapshot = [...snapshot, created];
        onStoreChange();
      };
      window.addEventListener("ledgersplit:group-created", handleGroupCreated);
      return () =>
        window.removeEventListener(
          "ledgersplit:group-created",
          handleGroupCreated,
        );
    },
  };
}

const ActiveGroupContext = React.createContext<{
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
  activeGroup:
    | (ReturnType<typeof composeShellState>["groups"][number] & {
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
      })
    | null;
  cycle: string;
  user:
    | (NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      })
    | null;
  updateReceiptStorageUsedBytes: (usedBytes: number) => void;
  updateUserPreferences: (
    patch: Partial<
      NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      }
    >,
  ) => void;
  updateGroupPreferences: (
    groupId: string,
    patch: Partial<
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
    >,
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
    group: ReturnType<typeof composeShellState>["groups"][number] & {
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
    },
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
} | null>(null);

export interface ActiveGroupProviderProps {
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
  user?:
    | (NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      })
    | null;
  initialGroupId?: string;
  initialCycle?: string;
  initialNotifications?: Array<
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
  onAddExpense?: () => void;
  children: React.ReactNode;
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
  const [localGroups, setLocalGroups] = React.useState<
    Array<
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
    >
  >([]);
  const [groupOverrides, setGroupOverrides] = React.useState<
    Record<
      string,
      Partial<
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
      >
    >
  >({});
  const splitCountStore = React.useMemo(
    () => createSplitCountStore(),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset deltas whenever groups prop reference changes
    [groups],
  );

  const splitCountDeltas = React.useSyncExternalStore(
    splitCountStore.subscribe,
    splitCountStore.getSnapshot,
    splitCountStore.getServerSnapshot,
  );

  const groupCreatedStore = React.useMemo(() => createGroupCreatedStore(), []);

  const createdGroups = React.useSyncExternalStore(
    groupCreatedStore.subscribe,
    groupCreatedStore.getSnapshot,
    groupCreatedStore.getServerSnapshot,
  );

  const mergedLocalGroups = React.useMemo(() => {
    if (createdGroups.length === 0) return localGroups;
    if (localGroups.length === 0) return createdGroups;
    const seen = new Set(localGroups.map((g) => g.id));
    const extras = createdGroups.filter((g) => !seen.has(g.id));
    return extras.length === 0 ? localGroups : [...extras, ...localGroups];
  }, [createdGroups, localGroups]);

  const archivedGroupIds = React.useMemo(
    () =>
      mergedLocalGroups
        .filter((g) => g.status === "ARCHIVED")
        .map((g) => g.id),
    [mergedLocalGroups],
  );

  const nonArchivedGroups = React.useMemo(() => {
    const baseById = new Map<
      string,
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
    >();
    for (const g of groups) {
      baseById.set(g.id, g);
    }
    for (const g of mergedLocalGroups) {
      const existing = baseById.get(g.id);
      baseById.set(g.id, existing ? { ...existing, ...g } : g);
    }
    const result: Array<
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
    > = [];
    for (const base of baseById.values()) {
      const override = groupOverrides[base.id];
      const merged = override ? { ...base, ...override } : base;
      if (merged.status === "ARCHIVED") continue;
      const delta = splitCountDeltas[merged.id] ?? 0;
      result.push(
        delta !== 0
          ? {
              ...merged,
              activeSplitCount: Math.max(0, merged.activeSplitCount + delta),
            }
          : merged,
      );
    }
    return result;
  }, [groupOverrides, groups, mergedLocalGroups, splitCountDeltas]);

  const availableIds = React.useMemo(
    () => nonArchivedGroups.map((g) => g.id),
    [nonArchivedGroups],
  );

  const urlState = useShellUrlState({
    availableIds,
    initialGroupId,
    initialCycle,
  });

  const activeGroup = React.useMemo(
    () =>
      nonArchivedGroups.find((g) => g.id === urlState.activeGroupId) ?? null,
    [nonArchivedGroups, urlState.activeGroupId],
  );

  const upsertGroup = React.useCallback(
    (
      group: ReturnType<typeof composeShellState>["groups"][number] & {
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
      },
      options?: { activate?: boolean },
    ) => {
      setLocalGroups((prev) => {
        const idx = prev.findIndex((item) => item.id === group.id);
        if (idx === -1) return [...prev, group];
        const next = [...prev];
        next[idx] = group;
        return next;
      });
      if (options?.activate && group.status !== "ARCHIVED") {
        urlState.activateGroupInUrl(group.id);
      }
    },
    [urlState],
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
    patch: Partial<
      NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      }
    >;
  } | null>(null);

  const notifState = useShellNotifications(initialNotifications);

  useShellRealtime({
    activeGroupId: urlState.activeGroupId,
    isOnline,
    userId: user?.id,
    onRefresh: urlState.refreshRouter,
    onNotificationsSynced: notifState.setRealtimeAddedNotifications,
  });

  const effectiveUser = React.useMemo<
    | (NonNullable<ReturnType<typeof composeShellState>["user"]> & {
        receiptStorageUsedBytes?: number;
      })
    | null
  >(() => {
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
    (
      patch: Partial<
        NonNullable<ReturnType<typeof composeShellState>["user"]> & {
          receiptStorageUsedBytes?: number;
        }
      >,
    ) => {
      if (!user) return;
      setUserPrefOverride((prev) => ({
        userId: user.id,
        patch:
          prev && prev.userId === user.id ? { ...prev.patch, ...patch } : patch,
      }));
    },
    [user],
  );

  const updateGroupPreferences = React.useCallback(
    (
      groupId: string,
      patch: Partial<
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
      >,
    ) => {
      if (!groupId) return;
      setGroupOverrides((prev) => ({
        ...prev,
        [groupId]: { ...(prev[groupId] ?? {}), ...patch },
      }));
    },
    [],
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
