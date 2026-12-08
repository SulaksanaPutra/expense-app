import type { Notification, NotificationType } from "@/types";
import type { ApiResponse, IsoDateString, Uuid } from "./common";

export interface ListNotificationsRequest {
  limit?: number;
  unreadOnly?: boolean;
}

export interface MarkNotificationsReadRequest {
  ids?: Uuid[];
}

export interface ListNotificationsOutput {
  notifications: Notification[];
  unreadCount: number;
}

export interface MarkNotificationsReadOutput {
  updatedCount: number;
}

export interface NotificationResource {
  id: Uuid;
  type: NotificationType;
  title: string;
  description: string;
  deltaCents: number | null;
  currency: string | null;
  href: string | null;
  isRead: boolean;
  unread: boolean;
  timestamp: IsoDateString;
  createdAt: IsoDateString;
  groupId?: Uuid | null;
  actorId?: Uuid | null;
  expenseId?: Uuid | null;
  revisionId?: Uuid | null;
}

export type ListNotificationsResponse = ApiResponse<
  NotificationResource[],
  { unreadCount: number }
>;

export type MarkNotificationsReadResponse = ApiResponse<{
  updatedCount: number;
}>;
