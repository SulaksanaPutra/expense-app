import type { ActionResult } from "@/dto/common";
import type {
  ListNotificationsRequest,
  ListNotificationsResponse,
  MarkNotificationsReadRequest,
  MarkNotificationsReadResponse,
  NotificationResource,
} from "@/dto/notifications";
import {
  listNotifications,
  markNotificationsRead,
} from "@/services/notifications.service";
import type { Notification } from "@/types";

export function mapNotificationToResource(
  notification: Notification,
): NotificationResource {
  return {
    id: notification.id,
    type: notification.type,
    title: notification.title,
    description: notification.description,
    deltaCents: notification.delta_cents,
    currency: notification.currency,
    href: notification.href,
    isRead: notification.is_read,
    unread: !notification.is_read,
    timestamp: notification.created_at,
    createdAt: notification.created_at,
    groupId: notification.group_id,
    actorId: notification.actor_id,
    expenseId: notification.expense_id,
    revisionId: notification.revision_id,
  };
}

export async function listNotificationsController(
  request: ListNotificationsRequest = {},
): Promise<ActionResult<ListNotificationsResponse>> {
  const result = await listNotifications(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data.notifications.map(mapNotificationToResource),
      meta: {
        unreadCount: result.data.unreadCount,
      },
    },
  };
}

export async function markNotificationsReadController(
  request: MarkNotificationsReadRequest = {},
): Promise<ActionResult<MarkNotificationsReadResponse>> {
  const result = await markNotificationsRead(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        updatedCount: result.data.updatedCount,
      },
    },
  };
}
