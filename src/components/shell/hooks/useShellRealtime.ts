"use client";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "../utils/notifications";
import { normalizeRealtimeNotificationPayload } from "../utils/shell-storage";
import type { NotificationResource } from "@/dto/notifications";
import { fetchJsonOrEmptyList, fetchJsonOrNull } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export function useShellRealtime({
  activeGroupId,
  isOnline,
  userId,
  onRefresh,
  onNotificationsSynced,
}: {
  activeGroupId: string;
  isOnline: boolean;
  userId?: string;
  onRefresh: () => void;
  onNotificationsSynced: (items: Array<Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>>) => void;
}): void {
  const needsCatchupRef = React.useRef(false);
  const pendingRefreshRef = React.useRef(false);
  const prevActiveGroupIdRef = React.useRef(activeGroupId);
  const lastSyncCursorRef = React.useRef<string | null>(null);
  const lastLedgerUpdatedAtRef = React.useRef<string | null>(null);
  const onRefreshRef = React.useRef(onRefresh);
  const onNotificationsSyncedRef = React.useRef(onNotificationsSynced);

  React.useEffect(() => {
    onRefreshRef.current = onRefresh;
  }, [onRefresh]);

  React.useEffect(() => {
    onNotificationsSyncedRef.current = onNotificationsSynced;
  }, [onNotificationsSynced]);

  React.useEffect(() => {
    if (prevActiveGroupIdRef.current !== activeGroupId) {
      prevActiveGroupIdRef.current = activeGroupId;
      lastSyncCursorRef.current = null;
      lastLedgerUpdatedAtRef.current = null;
    }

    if (!userId) {
      return;
    }

    if (!isOnline) {
      needsCatchupRef.current = true;
      return;
    }

    let active = true;
    let refreshTimer: number | null = null;
    let pollTimer: number | null = null;
    let notifAbortController: AbortController | null = null;
    let eventsAbortController: AbortController | null = null;

    const scheduleRefresh = () => {
      if (!active) return;
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        if (!active) return;
        if (
          typeof document !== "undefined" &&
          document.visibilityState === "hidden"
        ) {
          pendingRefreshRef.current = true;
          return;
        }
        pendingRefreshRef.current = false;
        onRefreshRef.current();
      }, 350);
    };

    const syncNotificationsFromApi = async () => {
      if (!active || typeof fetch !== "function") return;
      notifAbortController?.abort();
      notifAbortController = new AbortController();
      try {
        const payload = await fetchJsonOrEmptyList<{
          data: Record<string, unknown>[];
        }>("/api/notifications", {
          cache: "no-store",
          signal: notifAbortController.signal,
        });
        if (!active || !Array.isArray(payload.data)) return;
        const mapped = payload.data
          .map(normalizeRealtimeNotificationPayload)
          .filter((item): item is (Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>) => item !== null);
        onNotificationsSyncedRef.current(mapped);
      } catch (err) {
        if (!isAbortError(err)) {
          console.error("[shell-realtime] Notification sync failed:", err);
        }
      }
    };

    const dispatchLedgerChange = (groupId: string | null) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent<{ table: string; eventType: "INSERT" | "UPDATE" | "DELETE"; newRow: Record<string, unknown> | null; oldRow: Record<string, unknown> | null }>(
          REALTIME_LEDGER_CHANGE_EVENT,
          {
            detail: {
              table: "expenses",
              eventType: "UPDATE",
              newRow: groupId ? { group_id: groupId } : null,
              oldRow: null,
            },
          },
        ),
      );
    };

    const syncLiveEvents = async (options?: { forceCatchup?: boolean }) => {
      if (!active || typeof fetch !== "function") return;
      eventsAbortController?.abort();
      eventsAbortController = new AbortController();
      try {
        const params = new URLSearchParams();
        if (activeGroupId && activeGroupId !== ALL_GROUPS_VALUE) {
          params.set("groupId", activeGroupId);
        }
        if (lastSyncCursorRef.current) {
          params.set("since", lastSyncCursorRef.current);
        }
        const query = params.toString();
        const url = query
          ? `/api/realtime/events?${query}`
          : "/api/realtime/events";
        const payload = await fetchJsonOrNull<{
          data?: {
            cursor?: string;
            notifications?: Record<string, unknown>[];
            ledgerUpdatedAt?: string | null;
            hasChanges?: boolean;
          };
        }>(url, {
          cache: "no-store",
          signal: eventsAbortController.signal,
        });
        if (!active || !payload?.data) return;
        const syncData = payload.data;

        if (Array.isArray(syncData.notifications)) {
          const mapped = syncData.notifications
            .map(normalizeRealtimeNotificationPayload)
            .filter((item): item is (Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>) => item !== null);
          onNotificationsSyncedRef.current(mapped);
        }

        const prevCursor = lastSyncCursorRef.current;
        const prevLedgerAt = lastLedgerUpdatedAtRef.current;
        const nextCursor =
          typeof syncData.cursor === "string" ? syncData.cursor : null;
        const nextLedgerAt =
          typeof syncData.ledgerUpdatedAt === "string"
            ? syncData.ledgerUpdatedAt
            : null;

        if (nextCursor) {
          lastSyncCursorRef.current = nextCursor;
        }
        if (nextLedgerAt) {
          lastLedgerUpdatedAtRef.current = nextLedgerAt;
        }

        const cursorChanged =
          Boolean(prevCursor && nextCursor && nextCursor !== prevCursor) ||
          Boolean(syncData.hasChanges);
        const ledgerChanged = Boolean(
          nextLedgerAt && nextLedgerAt !== prevLedgerAt && prevLedgerAt !== null,
        );

        if (options?.forceCatchup || cursorChanged || ledgerChanged) {
          const scopedGroupId =
            activeGroupId && activeGroupId !== ALL_GROUPS_VALUE
              ? activeGroupId
              : null;
          dispatchLedgerChange(scopedGroupId);
          scheduleRefresh();
        }
      } catch (err) {
        if (!isAbortError(err)) {
          console.error("[shell-realtime] Live event sync failed:", err);
        }
      }
    };

    const handleFocus = () => {
      if (!active) return;
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        onRefreshRef.current();
      }
      void syncLiveEvents();
      void syncNotificationsFromApi();
    };

    const handleVisibilityChange = () => {
      if (!active) return;
      if (document.visibilityState !== "hidden") {
        if (pendingRefreshRef.current) {
          pendingRefreshRef.current = false;
          onRefreshRef.current();
        }
        void syncLiveEvents();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("focus", handleFocus);
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }

    const wasOffline = needsCatchupRef.current;
    needsCatchupRef.current = false;
    void syncLiveEvents({ forceCatchup: wasOffline });
    if (wasOffline) {
      void syncNotificationsFromApi();
    }

    pollTimer = window.setInterval(() => {
      if (!active) return;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      void syncLiveEvents();
    }, 15000);

    return () => {
      active = false;
      notifAbortController?.abort();
      eventsAbortController?.abort();
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [activeGroupId, isOnline, userId]);
}
