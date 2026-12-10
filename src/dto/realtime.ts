import { createTransformer } from "@/lib/transform";
import type { Notification } from "@/types";
import type { ApiResponse } from "./common";
import { NotificationResource } from "./notifications";

export interface PollRealtimeEventsOutput {
  cursor: string;
  notifications: Notification[];
  unreadCount: number;
  ledgerUpdatedAt: string | null;
  hasChanges: boolean;
  serverTime: string;
  groupId?: string;
}

export type RealtimeNotificationResource = NotificationResource;

export interface RealtimeSyncResource {
  cursor: string;
  notifications: RealtimeNotificationResource[];
  unreadCount: number;
  ledgerUpdatedAt: string | null;
  hasChanges: boolean;
}

export const RealtimeSyncResource = createTransformer<
  {
    cursor: string;
    notifications: Notification[];
    unreadCount: number;
    ledgerUpdatedAt: string | null;
    hasChanges: boolean;
  },
  RealtimeSyncResource
>("RealtimeSyncResource", {
  cursor: "cursor",
  notifications: (src) => NotificationResource.fromMany(src.notifications),
  unreadCount: "unreadCount",
  ledgerUpdatedAt: "ledgerUpdatedAt",
  hasChanges: "hasChanges",
});

export interface RealtimeEventsResource {
  cursor: string;
  notifications: RealtimeNotificationResource[];
  unreadCount: number;
  ledgerUpdatedAt: string | null;
  hasChanges: boolean;
  serverTime: string;
  groupId?: string | null;
}

export const RealtimeEventsResource = createTransformer<
  PollRealtimeEventsOutput,
  RealtimeEventsResource
>("RealtimeEventsResource", {
  cursor: "cursor",
  notifications: (src) => NotificationResource.fromMany(src.notifications),
  unreadCount: "unreadCount",
  ledgerUpdatedAt: "ledgerUpdatedAt",
  hasChanges: "hasChanges",
  serverTime: "serverTime",
  groupId: (src) => src.groupId ?? null,
});

export type PollRealtimeEventsResponse = ApiResponse<
  RealtimeEventsResource,
  { lastSyncedAt?: string }
>;
