import { z } from "zod";
import {
  type PollRealtimeEventsResponse,
  RealtimeEventsResource,
} from "@/dto/realtime";
import { AccessDeniedError, RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { notificationsService } from "@/services/notifications.service";
import { realtimeService } from "@/services/realtime.service";
import { sessionService } from "@/services/session.service";
import { settlementsService } from "@/services/settlements.service";
import { MEMBER_STATUS, type GroupMember, type Notification } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

async function resolveNotifications(userId: string): Promise<Notification[]> {
  try {
    const res = await notificationsService.list(userId, {
      page: 1,
      pageSize: 30,
    });
    return res.notifications;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

async function resolveLatestExpenseAt(
  groupId?: string,
): Promise<string | null> {
  try {
    const res = await expensesService.list({
      groupId,
      page: 1,
      pageSize: 1,
    });
    return res.expenses[0]?.created_at ?? null;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return null;
    }
    throw err;
  }
}

async function resolveLatestSettlementAt(
  groupId?: string,
): Promise<string | null> {
  if (!groupId) {
    return null;
  }
  try {
    const res = await settlementsService.list({
      groupId,
      page: 1,
      pageSize: 1,
    });
    return res.settlements[0]?.settled_at ?? null;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return null;
    }
    throw err;
  }
}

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
    resolveNotifications(userId),
    resolveLatestExpenseAt(groupId),
    resolveLatestSettlementAt(groupId),
  ]);

  const result = await realtimeService.pollEvents(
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
