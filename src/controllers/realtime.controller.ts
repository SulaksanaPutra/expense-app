import type {
  ActionResult,
  ApiResponse,
  IsoDateString,
  Uuid,
} from "@/dto/common";
import type { NotificationResource } from "@/dto/notifications";
import {
  type PollRealtimeEventsRequest,
  pollRealtimeEvents,
} from "@/services/realtime.service";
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

export async function pollRealtimeEventsController(
  request: PollRealtimeEventsRequest = {},
): Promise<ActionResult<ApiResponse<RealtimeEventsResource>>> {
  const result = await pollRealtimeEvents(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        cursor: result.data.cursor,
        notifications: result.data.notifications.map(mapNotificationToResource),
        unreadCount: result.data.unreadCount,
        ledgerUpdatedAt: result.data.ledgerUpdatedAt,
        hasChanges: result.data.hasChanges,
        serverTime: result.data.serverTime,
        ...(result.data.groupId ? { groupId: result.data.groupId } : {}),
      },
    },
  };
}
