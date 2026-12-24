"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { REALTIME_LEDGER_CHANGE_EVENT } from "../utils/notifications";
import { normalizeRealtimeNotificationPayload } from "../utils/shell-storage";
import type { NotificationResource } from "@/dto/notifications";
import {
  REALTIME_SSE_EVENT,
  type RealtimeEventResource,
} from "@/dto/realtime";
import { groupKeys, invalidateGroupDomain } from "@/utils/query-keys";
import { fetchJsonOrEmptyList, HttpRequestError } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const getNoopSnapshot = () => 0;
const FOCUS_SYNC_COOLDOWN_MS = 15_000;

function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

function getRateLimitBackoffMs(
  err: HttpRequestError,
  nextStreak: number,
): number {
  const details = err.details;
  const retryAfterSeconds =
    details &&
    typeof details === "object" &&
    "retryAfterSeconds" in details &&
    typeof (details as { retryAfterSeconds?: unknown }).retryAfterSeconds ===
      "number"
      ? (details as { retryAfterSeconds: number }).retryAfterSeconds
      : null;
  const exponentialSeconds = Math.min(60, 2 ** Math.min(nextStreak, 5));
  const effectiveSeconds =
    retryAfterSeconds !== null &&
    Number.isFinite(retryAfterSeconds) &&
    retryAfterSeconds > 0
      ? Math.max(retryAfterSeconds, exponentialSeconds)
      : exponentialSeconds;
  return Math.min(120, Math.ceil(effectiveSeconds)) * 1000;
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
  onNotificationsSynced: (
    items: Array<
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
    >,
  ) => void;
}): void {
  const queryClient = useQueryClient();
  const needsCatchupRef = React.useRef(false);
  const pendingRefreshRef = React.useRef(false);
  const rateLimitUntilMsRef = React.useRef(0);
  const rateLimitStreakRef = React.useRef(0);
  const lastCatchupMsRef = React.useRef(0);
  const isNotifSyncInFlightRef = React.useRef(false);
  const onRefreshRef = React.useRef(onRefresh);
  const onNotificationsSyncedRef = React.useRef(onNotificationsSynced);

  const subscribeOnRefresh = React.useCallback(() => {
    onRefreshRef.current = onRefresh;
    return () => {};
  }, [onRefresh]);

  React.useSyncExternalStore(
    subscribeOnRefresh,
    getNoopSnapshot,
    getNoopSnapshot,
  );

  const subscribeOnNotificationsSynced = React.useCallback(() => {
    onNotificationsSyncedRef.current = onNotificationsSynced;
    return () => {};
  }, [onNotificationsSynced]);

  React.useSyncExternalStore(
    subscribeOnNotificationsSynced,
    getNoopSnapshot,
    getNoopSnapshot,
  );

  const subscribeRealtime = React.useCallback(() => {
    if (!userId) {
      return () => {};
    }

    if (!isOnline) {
      needsCatchupRef.current = true;
      return () => {};
    }

    let active = true;
    let refreshTimer: number | null = null;
    let notifAbortController: AbortController | null = null;
    let eventSource: EventSource | null = null;

    const trimmedGroupId = activeGroupId.trim();
    const scopedGroupId =
      trimmedGroupId.length > 0 && trimmedGroupId !== ALL_GROUPS_VALUE
        ? trimmedGroupId
        : null;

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

    const dispatchLedgerChange = (payload?: Partial<RealtimeEventResource>) => {
      if (typeof window === "undefined") return;
      const groupId = payload?.groupId ?? scopedGroupId;
      const recordId = payload?.recordId ?? null;
      const deletedAt = payload?.deletedAt ?? null;
      window.dispatchEvent(
        new CustomEvent<{
          table: string;
          eventType: "INSERT" | "UPDATE" | "DELETE";
          newRow: Record<string, unknown> | null;
          oldRow: Record<string, unknown> | null;
        }>(REALTIME_LEDGER_CHANGE_EVENT, {
          detail: {
            table: payload?.table ?? "expenses",
            eventType: payload?.eventType ?? "UPDATE",
            newRow: {
              ...(groupId ? { group_id: groupId } : {}),
              ...(recordId ? { id: recordId } : {}),
              ...(deletedAt ? { deleted_at: deletedAt } : {}),
            },
            oldRow: recordId ? { id: recordId } : null,
          },
        }),
      );
    };

    const syncNotificationsFromApi = async () => {
      if (!active || typeof fetch !== "function") return;
      if (Date.now() < rateLimitUntilMsRef.current) return;
      if (isNotifSyncInFlightRef.current) return;

      isNotifSyncInFlightRef.current = true;
      notifAbortController?.abort();
      const localAbortController = new AbortController();
      notifAbortController = localAbortController;

      try {
        const notificationsRes = await fetchJsonOrEmptyList<{
          data: Record<string, unknown>[];
        }>("/api/notifications", {
          cache: "no-store",
          signal: localAbortController.signal,
        });
        rateLimitStreakRef.current = 0;
        rateLimitUntilMsRef.current = 0;
        if (!active) return;

        const rawNotifications = Array.isArray(notificationsRes.data)
          ? notificationsRes.data
          : [];
        const mapped = rawNotifications
          .map(normalizeRealtimeNotificationPayload)
          .filter(
            (
              item,
            ): item is Pick<
              NotificationResource,
              "id" | "title" | "description" | "timestamp" | "unread"
            > &
              Partial<
                Pick<
                  NotificationResource,
                  | "createdAt"
                  | "isRead"
                  | "href"
                  | "type"
                  | "deltaCents"
                  | "currency"
                >
              > => item !== null,
          );
        onNotificationsSyncedRef.current(mapped);
      } catch (err) {
        if (isAbortError(err)) return;
        if (err instanceof HttpRequestError && err.status === 429) {
          rateLimitStreakRef.current += 1;
          const backoffMs = getRateLimitBackoffMs(
            err,
            rateLimitStreakRef.current,
          );
          rateLimitUntilMsRef.current = Date.now() + backoffMs;
          console.warn(
            `[shell-realtime] Notification sync rate-limited; backing off ${Math.ceil(backoffMs / 1000)}s.`,
          );
          return;
        }
        console.error("[shell-realtime] Notification sync failed:", err);
      } finally {
        if (notifAbortController === localAbortController) {
          isNotifSyncInFlightRef.current = false;
        }
      }
    };

    const closeEventStream = () => {
      if (eventSource) {
        eventSource.close();
        eventSource = null;
      }
    };

    const openEventStream = () => {
      if (!active || eventSource || typeof EventSource !== "function") return;
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }

      const streamParams = new URLSearchParams();
      if (scopedGroupId) {
        streamParams.set("groupId", scopedGroupId);
      }
      const query = streamParams.toString();
      const streamUrl = query
        ? `/api/realtime/events?${query}`
        : "/api/realtime/events";

      const source = new EventSource(streamUrl);
      eventSource = source;

      source.addEventListener(REALTIME_SSE_EVENT.LEDGER_CHANGE, (msg) => {
        if (!active) return;
        let parsed: Partial<RealtimeEventResource> | undefined;
        try {
          parsed = JSON.parse(
            (msg as MessageEvent<string>).data,
          ) as Partial<RealtimeEventResource>;
        } catch {
          parsed = undefined;
        }
        void invalidateGroupDomain(queryClient, {
          groupId: parsed?.groupId ?? scopedGroupId ?? undefined,
          userId,
          scope: "all",
        });
        dispatchLedgerChange(parsed);
      });

      source.addEventListener(REALTIME_SSE_EVENT.NOTIFICATION, () => {
        if (!active) return;
        void syncNotificationsFromApi();
      });

      source.addEventListener(REALTIME_SSE_EVENT.RECONNECT, () => {
        if (!active) return;
        closeEventStream();
        openEventStream();
      });
    };

    const catchUpIfStale = (force = false) => {
      if (!active) return;
      const now = Date.now();
      if (!force && now - lastCatchupMsRef.current < FOCUS_SYNC_COOLDOWN_MS) {
        return;
      }
      lastCatchupMsRef.current = now;
      void syncNotificationsFromApi();
      if (force) {
        void queryClient.invalidateQueries({ queryKey: groupKeys.all });
        scheduleRefresh();
        dispatchLedgerChange();
      }
    };

    const handleFocus = () => {
      if (!active) return;
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        onRefreshRef.current();
      }
      openEventStream();
    };

    const handleVisibilityChange = () => {
      if (!active) return;
      if (document.visibilityState === "hidden") {
        closeEventStream();
        return;
      }
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        onRefreshRef.current();
      }
      const needsReconnectCatchup = eventSource === null;
      openEventStream();
      if (needsReconnectCatchup) {
        catchUpIfStale(false);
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
    openEventStream();
    if (wasOffline) {
      catchUpIfStale(true);
    }

    return () => {
      active = false;
      isNotifSyncInFlightRef.current = false;
      notifAbortController?.abort();
      closeEventStream();
      if (refreshTimer !== null) {
        window.clearTimeout(refreshTimer);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("focus", handleFocus);
      }
      if (typeof document !== "undefined") {
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange,
        );
      }
    };
  }, [activeGroupId, isOnline, queryClient, userId]);

  React.useSyncExternalStore(
    subscribeRealtime,
    getNoopSnapshot,
    getNoopSnapshot,
  );
}
