import { createTransformer } from "@/lib/transform";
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

export const NotificationResource = createTransformer<
  Notification,
  NotificationResource
>("NotificationResource", {
  id: "id",
  type: "type",
  title: "title",
  description: "description",
  deltaCents: "delta_cents",
  currency: "currency",
  href: "href",
  isRead: (src) => Boolean(src.is_read),
  unread: (src) => !src.is_read,
  timestamp: "created_at",
  createdAt: "created_at",
  groupId: "group_id",
  actorId: "actor_id",
  expenseId: "expense_id",
  revisionId: "revision_id",
});

export type ListNotificationsResponse = ApiResponse<
  NotificationResource[],
  { totalCount?: number; limit?: number }
>;

export type MarkNotificationsReadResponse = ApiResponse<{
  updatedCount: number;
}>;
