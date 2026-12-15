import { z } from "zod";
import {
  type PollRealtimeEventsOutput,
  type PollRealtimeEventsResponse,
  RealtimeEventsResource,
} from "@/dto/realtime";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import {
  AccessDeniedError,
  ERROR_DETAIL_CODES,
  RecordNotFoundError,
} from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { notificationsService } from "@/services/notifications.service";
import { sessionService } from "@/services/session.service";
import { settlementsService } from "@/services/settlements.service";
import { BOOLEAN_STRING } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

function maxIsoTimestamp(
  timestamps: Array<string | null | undefined>,
): string | null {
  return timestamps.reduce<{ best: string | null; bestMs: number }>(
    (acc, ts) => {
      if (!ts) return acc;
      const ms = new Date(ts).getTime();
      if (!Number.isNaN(ms) && ms > acc.bestMs) {
        return { best: ts, bestMs: ms };
      }
      return acc;
    },
    { best: null, bestMs: -Infinity },
  ).best;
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
            z
              .enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE])
              .transform((v) => v === BOOLEAN_STRING.TRUE),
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

  let notifications: PollRealtimeEventsOutput["notifications"];
  let latestExpenseAt: string | null;
  let latestSettlementAt: string | null;

  if (groupId) {
    try {
      await assertActiveGroupMember(
        async () => userId,
        (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
        ERROR_DETAIL_CODES.FORBIDDEN,
      );
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: ERROR_DETAIL_CODES.FORBIDDEN });
      }
      throw err;
    }
    const [notificationsRes, expensesRes, settlementsRes] = await Promise.all([
      notificationsService.list(userId, { page: 1, pageSize: 30 }),
      expensesService.list({ groupId, page: 1, pageSize: 1 }),
      settlementsService.list({ groupId, page: 1, pageSize: 1 }),
    ]);
    notifications = notificationsRes.notifications;
    latestExpenseAt = expensesRes.expenses[0]?.created_at ?? null;
    latestSettlementAt = settlementsRes.settlements[0]?.settled_at ?? null;
  } else {
    const [notificationsRes, expensesRes] = await Promise.all([
      notificationsService.list(userId, { page: 1, pageSize: 30 }),
      expensesService.list({ page: 1, pageSize: 1 }),
    ]);
    notifications = notificationsRes.notifications;
    latestExpenseAt = expensesRes.expenses[0]?.created_at ?? null;
    latestSettlementAt = null;
  }

  const since = input.since?.trim() || null;
  const latestNotifAt = notifications[0]?.created_at ?? null;
  const ledgerUpdatedAt = maxIsoTimestamp([
    latestExpenseAt,
    latestSettlementAt,
  ]);
  const serverTime = new Date().toISOString();
  const cursor =
    maxIsoTimestamp([latestNotifAt, ledgerUpdatedAt]) ?? serverTime;

  const sinceMs = since ? new Date(since).getTime() : NaN;
  const cursorMs = new Date(cursor).getTime();
  const hasChanges =
    Boolean(since) &&
    !Number.isNaN(sinceMs) &&
    !Number.isNaN(cursorMs) &&
    cursorMs > sinceMs;

  const unreadCount = notifications.filter((item) => !item.is_read).length;

  const result: PollRealtimeEventsOutput = {
    cursor,
    notifications,
    unreadCount,
    ledgerUpdatedAt,
    hasChanges,
    serverTime,
    ...(groupId ? { groupId } : {}),
  };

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
