import { z } from "zod";
import {
  type ListNotificationsResponse,
  type MarkNotificationsReadResponse,
  NotificationResource,
} from "@/dto/notifications";
import { parseInput } from "@/lib/validation";
import {
  listNotifications,
  markNotificationsRead,
} from "@/services/notifications.service";

export async function listNotificationsController(
  rawInput: unknown = {},
): Promise<ListNotificationsResponse> {
  const request = parseInput(
    z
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
      .default({}),
    rawInput,
  );
  const result = await listNotifications(request);

  return {
    data: NotificationResource.fromMany(result.notifications),
    meta: {
      unreadCount: result.unreadCount,
    },
  };
}

export async function markNotificationsReadController(
  rawInput: unknown = {},
): Promise<MarkNotificationsReadResponse> {
  const request = parseInput(
    z
      .object({
        ids: z.array(z.string().uuid()).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await markNotificationsRead(request);

  return {
    data: {
      updatedCount: result.updatedCount,
    },
  };
}
