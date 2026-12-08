import { z } from "zod";
import {
  type ListNotificationsResponse,
  type MarkNotificationsReadResponse,
  NotificationResource,
} from "@/dto/notifications";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { notificationsService } from "@/services/notifications.service";
import { sessionService } from "@/services/session.service";

async function list(
  rawInput: unknown = {},
): Promise<ListNotificationsResponse> {
  const request = parseInput(
    z
      .object({
        limit: z.coerce.number().int().min(1).max(100).optional(),
        page: z.coerce.number().int().positive().optional(),
        pageSize: z.coerce.number().int().min(1).max(100).optional(),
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

  const userId = await sessionService.getUserId();

  try {
    const result = await notificationsService.list(userId, request);
    return {
      data: NotificationResource.fromMany(result.notifications),
      meta: {
        totalCount: result.totalCount,
        limit: request.pageSize ?? request.limit ?? 30,
        unreadCount: result.unreadCount,
      } as ListNotificationsResponse["meta"],
    };
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          totalCount: 0,
          limit: request.pageSize ?? request.limit ?? 30,
          unreadCount: 0,
        } as ListNotificationsResponse["meta"],
      };
    }
    throw err;
  }
}

async function markRead(
  rawInput: unknown = {},
): Promise<MarkNotificationsReadResponse> {
  const request = parseInput(
    z
      .object({
        ids: z.array(z.uuid()).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();

  try {
    const result = await notificationsService.markRead(userId, request);
    return {
      data: {
        updatedCount: result.updatedCount,
      },
    };
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: {
          updatedCount: 0,
        },
      };
    }
    throw err;
  }
}

export const notificationsController = {
  list,
  markRead,
};
