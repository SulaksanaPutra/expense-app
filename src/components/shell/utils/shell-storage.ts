"use client";

import { formatNotificationTimestamp } from "./notifications";
import type { NotificationResource } from "@/dto/notifications";

export const SIDEBAR_COLLAPSED_STORAGE_KEY = "ledgersplit:sidebar-collapsed";
const SIDEBAR_STORAGE_EVENT = "ledgersplit:sidebar-collapsed-change";

export function normalizeRealtimeNotificationPayload(
  raw: Record<string, unknown>,
):
  | (Pick<
      NotificationResource,
      "id" | "title" | "description" | "timestamp" | "unread"
    > &
      Partial<
        Pick<
          NotificationResource,
          "createdAt" | "isRead" | "href" | "type" | "deltaCents" | "currency"
        >
      >)
  | null {
  const id = typeof raw.id === "string" ? raw.id : "";
  if (!id) return null;
  const createdAt =
    typeof raw.createdAt === "string"
      ? raw.createdAt
      : new Date().toISOString();
  const isRead = typeof raw.isRead === "boolean" ? raw.isRead : false;
  return {
    id,
    type:
      typeof raw.type === "string"
        ? (raw.type as NotificationResource["type"])
        : undefined,
    title: typeof raw.title === "string" ? raw.title : "",
    description: typeof raw.description === "string" ? raw.description : "",
    timestamp:
      typeof raw.timestamp === "string"
        ? formatNotificationTimestamp(raw.timestamp)
        : formatNotificationTimestamp(createdAt),
    createdAt,
    isRead,
    unread: typeof raw.unread === "boolean" ? raw.unread : !isRead,
    href: typeof raw.href === "string" ? raw.href : null,
    deltaCents: typeof raw.deltaCents === "number" ? raw.deltaCents : null,
    currency: typeof raw.currency === "string" ? raw.currency : null,
  };
}

export function subscribeSidebarCollapsed(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SIDEBAR_COLLAPSED_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(SIDEBAR_STORAGE_EVENT, callback);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(SIDEBAR_STORAGE_EVENT, callback);
  };
}

export function getSidebarCollapsedSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  let collapsed = false;
  try {
    collapsed =
      window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch (err) {
    console.warn("[shell-storage] Unable to read sidebar preference:", err);
  }
  return collapsed;
}

export function getSidebarCollapsedServerSnapshot(): boolean {
  return false;
}

export function writeSidebarCollapsed(next: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      SIDEBAR_COLLAPSED_STORAGE_KEY,
      next ? "true" : "false",
    );
    window.dispatchEvent(new Event(SIDEBAR_STORAGE_EVENT));
  } catch (err) {
    console.warn("[shell-storage] Unable to persist sidebar preference:", err);
  }
}

export function subscribeOnlineStatus(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

export function getOnlineSnapshot(): boolean {
  if (typeof navigator === "undefined") return true;
  return navigator.onLine;
}

export function getOnlineServerSnapshot(): boolean {
  return true;
}
