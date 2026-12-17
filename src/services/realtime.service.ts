import type { PollRealtimeEventsOutput } from "@/dto/realtime";
import { queryExpenses } from "@/services/readers/expenses";
import { queryNotificationsByUser } from "@/services/readers/notifications";
import { querySettlementsByGroup } from "@/services/readers/settlements";
import { sessionService } from "@/services/session.service";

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

async function poll(input: {
  userId: string;
  groupId?: string;
  since?: string | null;
}): Promise<PollRealtimeEventsOutput> {
  const { userId, groupId } = input;
  const supabase = await sessionService.getClient();

  let notifications: PollRealtimeEventsOutput["notifications"];
  let latestExpenseAt: string | null;
  let latestSettlementAt: string | null;

  const notificationsPromise = queryNotificationsByUser(supabase, userId, {
    limit: 30,
  });

  if (groupId) {
    const [notificationsRows, expensesRows, settlementsRows] =
      await Promise.all([
        notificationsPromise,
        queryExpenses(supabase, {
          groupId,
          orderByCreatedAtDesc: true,
          limit: 1,
        }),
        querySettlementsByGroup(supabase, groupId, { limit: 1 }),
      ]);
    notifications = notificationsRows;
    latestExpenseAt = expensesRows[0]?.created_at ?? null;
    latestSettlementAt = settlementsRows[0]?.settled_at ?? null;
  } else {
    const [notificationsRows, expensesRows] = await Promise.all([
      notificationsPromise,
      queryExpenses(supabase, {
        orderByCreatedAtDesc: true,
        limit: 1,
      }),
    ]);
    notifications = notificationsRows;
    latestExpenseAt = expensesRows[0]?.created_at ?? null;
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

  return {
    cursor,
    notifications,
    unreadCount,
    ledgerUpdatedAt,
    hasChanges,
    serverTime,
    ...(groupId ? { groupId } : {}),
  };
}

export const realtimeService = {
  poll,
};
