"use client";

import * as React from "react";
import type { NotificationResource } from "@/dto/notifications";

export function useShellNotifications(
  initialNotifications: Array<Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>>,
) {
  const [readNotificationIds, setReadNotificationIds] = React.useState<
    Set<string>
  >(() => new Set());
  const [realtimeAddedNotifications, setRealtimeAddedNotifications] =
    React.useState<Array<Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>>>([]);

  const notifications = React.useMemo<Array<Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>>>(() => {
    const byId = new Map<string, Pick<NotificationResource, "id" | "title" | "description" | "timestamp" | "unread"> & Partial<Pick<NotificationResource, "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency">>>();
    for (const item of realtimeAddedNotifications) byId.set(item.id, item);
    for (const item of initialNotifications) {
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
    const merged = Array.from(byId.values()).map((item) =>
      readNotificationIds.has(item.id)
        ? { ...item, unread: false, isRead: true }
        : item,
    );
    merged.sort((a, b) =>
      a.createdAt && b.createdAt
        ? Date.parse(b.createdAt) - Date.parse(a.createdAt)
        : 0,
    );
    return merged.slice(0, 30);
  }, [initialNotifications, readNotificationIds, realtimeAddedNotifications]);

  const markNotificationRead = React.useCallback((id: string) => {
    if (!id) return;
    setReadNotificationIds((prev) =>
      prev.has(id) ? prev : new Set(prev).add(id),
    );
    if (typeof fetch === "function") {
      void fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ids: [id] }),
      }).catch((err) => console.error("[notifications] Mark read failed:", err));
    }
  }, []);

  const markAllNotificationsRead = React.useCallback(() => {
    setReadNotificationIds((prev) => {
      const next = new Set(prev);
      for (const item of notifications) next.add(item.id);
      return next;
    });
    if (typeof fetch === "function") {
      void fetch("/api/notifications", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      }).catch((err) =>
        console.error("[notifications] Mark all read failed:", err),
      );
    }
  }, [notifications]);

  const unreadNotificationCount = React.useMemo(
    () => notifications.filter((n) => n.unread).length,
    [notifications],
  );

  return {
    notifications,
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
    setRealtimeAddedNotifications,
  };
}
