import { z } from "zod";
import type {
  ListNotificationsResponse,
  MarkNotificationsReadResponse,
  NotificationResource,
} from "@/dto/notifications";
import { ValidationError } from "@/lib/errors";
import {
  listNotifications,
  markNotificationsRead,
} from "@/services/notifications.service";
import type { Notification } from "@/types";

const listNotificationsSchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).optional(),
    unreadOnly: z
      .union([
        z.boolean(),
        z.enum(["true", "false"]).transform((v) => v === "true"),
      ])
      .optional(),
  })
  .optional()
  .default({});

const markNotificationsReadSchema = z
  .object({
    ids: z.array(z.string().uuid()).optional(),
  })
  .optional()
  .default({});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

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
  rawInput: unknown = {},
): Promise<ListNotificationsResponse> {
  const request = parseInput(listNotificationsSchema, rawInput);
  const result = await listNotifications(request);

  return {
    data: result.notifications.map(mapNotificationToResource),
    meta: {
      unreadCount: result.unreadCount,
    },
  };
}

export async function markNotificationsReadController(
  rawInput: unknown = {},
): Promise<MarkNotificationsReadResponse> {
  const request = parseInput(markNotificationsReadSchema, rawInput);
  const result = await markNotificationsRead(request);

  return {
    data: {
      updatedCount: result.updatedCount,
    },
  };
}
