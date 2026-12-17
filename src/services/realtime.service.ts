import type { PollRealtimeEventsOutput } from "@/dto/realtime";
import { expensesService } from "@/services/expenses.service";
import { notificationsService } from "@/services/notifications.service";
import { settlementsService } from "@/services/settlements.service";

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

  let notifications: PollRealtimeEventsOutput["notifications"];
  let latestExpenseAt: string | null;
  let latestSettlementAt: string | null;

  if (groupId) {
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
