"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { REALTIME_LEDGER_CHANGE_EVENT } from "../utils/notifications";
import { normalizeRealtimeNotificationPayload } from "../utils/shell-storage";
import type { ExpenseResource } from "@/dto/expenses";
import type { NotificationResource } from "@/dto/notifications";
import type { SettlementResource } from "@/dto/settlements";
import { groupKeys, invalidateGroupDomain } from "@/utils/query-keys";
import { fetchJsonOrEmptyList, HttpRequestError } from "@/utils/http";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const getNoopSnapshot = () => 0;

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

function maxIsoTimestamp(
  timestamps: Array<string | null | undefined>,
): string | null {
  return timestamps.reduce<{ best: string | null; bestMs: number }>(
    (acc, ts) => {
      if (!ts) return acc;
      const ms = new Date(ts).getTime();
      if (!Number.isNaN(ms) && ms > acc.bestMs) {
        return { best: ts, bestMs: ms };
      }
      return acc;
    },
    { best: null, bestMs: -Infinity },
  ).best;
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
  const routerPathname = usePathname();
  const needsCatchupRef = React.useRef(false);
  const pendingRefreshRef = React.useRef(false);
  const prevActiveGroupIdRef = React.useRef(activeGroupId);
  const lastSyncCursorRef = React.useRef<string | null>(null);
  const lastLedgerUpdatedAtRef = React.useRef<string | null>(null);
  const rateLimitUntilMsRef = React.useRef(0);
  const rateLimitStreakRef = React.useRef(0);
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
    if (prevActiveGroupIdRef.current !== activeGroupId) {
      prevActiveGroupIdRef.current = activeGroupId;
      lastSyncCursorRef.current = null;
      lastLedgerUpdatedAtRef.current = null;
    }

    if (!userId) {
      return () => {};
    }

    if (!isOnline) {
      needsCatchupRef.current = true;
      return () => {};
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
      if (Date.now() < rateLimitUntilMsRef.current) return;
      notifAbortController?.abort();
      notifAbortController = new AbortController();
      try {
        const payload = await fetchJsonOrEmptyList<{
          data: Record<string, unknown>[];
        }>("/api/notifications", {
          cache: "no-store",
          signal: notifAbortController.signal,
        });
        rateLimitStreakRef.current = 0;
        rateLimitUntilMsRef.current = 0;
        if (!active || !Array.isArray(payload.data)) return;
        const mapped = payload.data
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
      }
    };

    const dispatchLedgerChange = (groupId: string | null) => {
      if (typeof window === "undefined") return;
      window.dispatchEvent(
        new CustomEvent<{
          table: string;
          eventType: "INSERT" | "UPDATE" | "DELETE";
          newRow: Record<string, unknown> | null;
          oldRow: Record<string, unknown> | null;
        }>(REALTIME_LEDGER_CHANGE_EVENT, {
          detail: {
            table: "expenses",
            eventType: "UPDATE",
            newRow: groupId ? { group_id: groupId } : null,
            oldRow: null,
          },
        }),
      );
    };

    const syncLiveEvents = async (options?: { forceCatchup?: boolean }) => {
      if (!active || typeof fetch !== "function") return;
      if (Date.now() < rateLimitUntilMsRef.current) return;
      eventsAbortController?.abort();
      eventsAbortController = new AbortController();
      try {
        const trimmedGroupId = activeGroupId.trim();
        const scopedGroupId =
          trimmedGroupId.length > 0 && trimmedGroupId !== ALL_GROUPS_VALUE
            ? trimmedGroupId
            : null;
        const requestInit: RequestInit = {
          cache: "no-store",
          signal: eventsAbortController.signal,
        };
        const currentPathname =
          routerPathname ||
          (typeof window !== "undefined" ? window.location.pathname : "");
        const shouldPollLedger =
          currentPathname === "/dashboard" || currentPathname === "/expenses";
        const expensesParams = new URLSearchParams({
          page: "1",
          pageSize: "1",
        });
        if (scopedGroupId) {
          expensesParams.set("groupId", scopedGroupId);
        }
        const expensesPromise: Promise<{
          data: Array<Pick<ExpenseResource, "createdAt">>;
        }> = shouldPollLedger
          ? fetchJsonOrEmptyList<{
              data: Array<Pick<ExpenseResource, "createdAt">>;
            }>(`/api/expenses?${expensesParams.toString()}`, requestInit)
          : Promise.resolve({ data: [] });
        const settlementsPromise: Promise<{
          data: Array<Pick<SettlementResource, "settledAt">>;
        }> =
          shouldPollLedger && scopedGroupId
            ? fetchJsonOrEmptyList<{
                data: Array<Pick<SettlementResource, "settledAt">>;
              }>(
                `/api/settlements?${new URLSearchParams({
                  groupId: scopedGroupId,
                  page: "1",
                  pageSize: "1",
                }).toString()}`,
                requestInit,
              )
            : Promise.resolve({ data: [] });

        const [notificationsRes, expensesRes, settlementsRes] =
          await Promise.all([
            fetchJsonOrEmptyList<{ data: Record<string, unknown>[] }>(
              "/api/notifications",
              requestInit,
            ),
            expensesPromise,
            settlementsPromise,
          ]);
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

        const firstNotif = rawNotifications[0];
        const latestNotifAt =
          firstNotif && typeof firstNotif.createdAt === "string"
            ? firstNotif.createdAt
            : null;
        const firstExpense = Array.isArray(expensesRes.data)
          ? expensesRes.data[0]
          : undefined;
        const latestExpenseAt =
          firstExpense && typeof firstExpense.createdAt === "string"
            ? firstExpense.createdAt
            : null;
        const firstSettlement = Array.isArray(settlementsRes.data)
          ? settlementsRes.data[0]
          : undefined;
        const latestSettlementAt =
          firstSettlement && typeof firstSettlement.settledAt === "string"
            ? firstSettlement.settledAt
            : null;

        const ledgerUpdatedAt = maxIsoTimestamp([
          latestExpenseAt,
          latestSettlementAt,
        ]);
        const cursor: string | null = maxIsoTimestamp([
          latestNotifAt,
          ledgerUpdatedAt,
        ]);

        const prevCursor = lastSyncCursorRef.current;
        const prevLedgerAt = lastLedgerUpdatedAtRef.current;
        const prevCursorMs = prevCursor ? new Date(prevCursor).getTime() : NaN;
        const cursorMs = cursor ? new Date(cursor).getTime() : NaN;
        const hasChanges =
          prevCursor !== null &&
          cursor !== null &&
          !Number.isNaN(prevCursorMs) &&
          !Number.isNaN(cursorMs) &&
          cursorMs > prevCursorMs;

        if (cursor !== null) {
          lastSyncCursorRef.current = cursor;
        }
        if (ledgerUpdatedAt) {
          lastLedgerUpdatedAtRef.current = ledgerUpdatedAt;
        }

        const cursorChanged =
          (cursor !== null && prevCursor !== null && cursor !== prevCursor) ||
          hasChanges;
        const ledgerChanged = Boolean(
          ledgerUpdatedAt &&
          ledgerUpdatedAt !== prevLedgerAt &&
          prevLedgerAt !== null,
        );

        if (options?.forceCatchup || cursorChanged || ledgerChanged) {
          if (options?.forceCatchup) {
            void queryClient.invalidateQueries({ queryKey: groupKeys.all });
            scheduleRefresh();
          } else {
            void invalidateGroupDomain(queryClient, {
              groupId: scopedGroupId ?? undefined,
              userId,
              scope: ledgerChanged ? "metrics" : "all",
            });
          }
          dispatchLedgerChange(scopedGroupId);
        }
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
            `[shell-realtime] Live event sync rate-limited; backing off ${Math.ceil(backoffMs / 1000)}s.`,
          );
          return;
        }
        console.error("[shell-realtime] Live event sync failed:", err);
      }
    };

    const handleFocus = () => {
      if (!active) return;
      if (pendingRefreshRef.current) {
        pendingRefreshRef.current = false;
        onRefreshRef.current();
      }
      void syncLiveEvents();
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
    if (wasOffline) {
      void syncLiveEvents({ forceCatchup: true });
      void syncNotificationsFromApi();
    } else {
      void syncLiveEvents();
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
    }, 60000);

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
        document.removeEventListener(
          "visibilitychange",
          handleVisibilityChange,
        );
      }
    };
  }, [activeGroupId, isOnline, queryClient, routerPathname, userId]);

  React.useSyncExternalStore(
    subscribeRealtime,
    getNoopSnapshot,
    getNoopSnapshot,
  );
}
