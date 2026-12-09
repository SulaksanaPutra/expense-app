import { createTransformer } from "@/lib/transform";
import type { Notification } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";
import { NotificationResource } from "./notifications";

export interface PollRealtimeEventsRequest {
  groupId?: Uuid;
  since?: IsoDateString | null;
}

export interface PollRealtimeEventsOutput {
  cursor: IsoDateString;
  notifications: Notification[];
  unreadCount: number;
  ledgerUpdatedAt: IsoDateString | null;
  hasChanges: boolean;
  serverTime: IsoDateString;
  groupId?: Uuid;
}

export type RealtimeNotificationResource = NotificationResource;

export interface RealtimeSyncResource {
  cursor: IsoDateString;
  notifications: RealtimeNotificationResource[];
  unreadCount: number;
  ledgerUpdatedAt: IsoDateString | null;
  hasChanges: boolean;
}

export const RealtimeSyncResource = createTransformer<
  {
    cursor: IsoDateString;
    notifications: Notification[];
    unreadCount: number;
    ledgerUpdatedAt: IsoDateString | null;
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
  cursor: IsoDateString;
  notifications: RealtimeNotificationResource[];
  unreadCount: number;
  ledgerUpdatedAt: IsoDateString | null;
  hasChanges: boolean;
  serverTime: IsoDateString;
  groupId?: Uuid | null;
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
  { lastSyncedAt?: IsoDateString }
>;
