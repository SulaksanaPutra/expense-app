import { z } from "zod";
import type { ApiResponse, IsoDateString, Uuid } from "@/dto/common";
import type { NotificationResource } from "@/dto/notifications";
import { ValidationError } from "@/lib/errors";
import { pollRealtimeEvents } from "@/services/realtime.service";
import { mapNotificationToResource } from "./notifications.controller";

export interface RealtimeEventsResource {
  cursor: IsoDateString;
  notifications: NotificationResource[];
  unreadCount: number;
  ledgerUpdatedAt: IsoDateString | null;
  hasChanges: boolean;
  serverTime: IsoDateString;
  groupId?: Uuid;
}

const pollRealtimeEventsSchema = z
  .object({
    groupId: z.string().optional(),
    since: z.string().nullable().optional(),
    stream: z
      .union([
        z.boolean(),
        z.enum(["true", "false"]).transform((v) => v === "true"),
      ])
      .optional(),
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

export async function pollRealtimeEventsController(
  rawInput: unknown = {},
): Promise<ApiResponse<RealtimeEventsResource, { serverTime: IsoDateString }>> {
  const input = parseInput(pollRealtimeEventsSchema, rawInput);
  const result = await pollRealtimeEvents({
    groupId: input.groupId,
    since: input.since ?? null,
  });

  return {
    data: {
      cursor: result.cursor,
      notifications: result.notifications.map(mapNotificationToResource),
      unreadCount: result.unreadCount,
      ledgerUpdatedAt: result.ledgerUpdatedAt,
      hasChanges: result.hasChanges,
      serverTime: result.serverTime,
      ...(result.groupId ? { groupId: result.groupId } : {}),
    },
    meta: {
      serverTime: new Date().toISOString(),
    },
  };
}
