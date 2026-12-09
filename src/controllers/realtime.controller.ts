import { z } from "zod";
import {
  type PollRealtimeEventsResponse,
  RealtimeEventsResource,
} from "@/dto/realtime";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { pollRealtimeEvents } from "@/lib/realtime";
import { parseInput } from "@/lib/validation";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { notificationsService } from "@/services/notifications.service";
import { sessionService } from "@/services/session.service";
import { settlementsService } from "@/services/settlements.service";
import { MEMBER_STATUS, type GroupMember, type Notification } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

async function poll(
  rawInput: unknown = {},
): Promise<PollRealtimeEventsResponse> {
  const input = parseInput(
    z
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
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const rawGroupId = input.groupId?.trim() ?? "";
  const groupId =
    rawGroupId.length > 0 && rawGroupId !== ALL_GROUPS_VALUE
      ? rawGroupId
      : undefined;

  if (groupId) {
    let membership: GroupMember;
    try {
      membership = await groupMembersService.getByGroupAndUser(groupId, userId);
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: "FORBIDDEN" });
      }
      throw err;
    }

    if (
      membership.status !== MEMBER_STATUS.ACTIVE &&
      membership.status !== MEMBER_STATUS.FORMER_MEMBER
    ) {
      throw new AccessDeniedError({ code: "FORBIDDEN" });
    }
  }

  const [notifications, latestExpenseAt, latestSettlementAt] = await Promise.all([
    notificationsService
      .list(userId, { page: 1, pageSize: 30 })
      .then((res): Notification[] => res.notifications)
      .catch((err: unknown): Notification[] => {
        if (err instanceof RecordNotFoundError) {
          return [];
        }
        throw err;
      }),
    expensesService
      .list({ groupId, page: 1, pageSize: 1 })
      .then((res): string | null => res.expenses[0]?.created_at ?? null)
      .catch((err: unknown): string | null => {
        if (err instanceof RecordNotFoundError) {
          return null;
        }
        throw err;
      }),
    groupId
      ? settlementsService
          .list({ groupId, page: 1, pageSize: 1 })
          .then((res): string | null => res.settlements[0]?.settled_at ?? null)
          .catch((err: unknown): string | null => {
            if (err instanceof RecordNotFoundError) {
              return null;
            }
            throw err;
          })
      : Promise.resolve<string | null>(null),
  ]);

  const result = await pollRealtimeEvents(
    userId,
    {
      groupId,
      since: input.since ?? null,
    },
    {
      notifications,
      latestExpenseAt,
      latestSettlementAt,
    },
  );

  return {
    data: RealtimeEventsResource.from(result),
    meta: {
      lastSyncedAt: result.serverTime,
    },
  };
}

export const realtimeController = {
  poll,
};
