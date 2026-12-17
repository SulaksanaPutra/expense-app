import type { PollRealtimeEventsOutput } from "@/dto/realtime";
import { sessionService } from "@/services/session.service";
import {
  EXPENSE_TABLE,
  NOTIFICATIONS_COLUMN,
  NOTIFICATIONS_SELECT,
  NOTIFICATIONS_TABLE,
} from "@/types";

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

  const notificationsQuery = supabase
    .from(NOTIFICATIONS_TABLE.NOTIFICATIONS)
    .select(NOTIFICATIONS_SELECT.LIST)
    .eq(NOTIFICATIONS_COLUMN.USER_ID, userId)
    .order(NOTIFICATIONS_COLUMN.CREATED_AT, { ascending: false })
    .limit(30);

  if (groupId) {
    const [notificationsRows, expensesRows, settlementsRows] =
      await Promise.all([
        notificationsQuery,
        supabase
          .from(EXPENSE_TABLE.EXPENSES)
          .select("*")
          .is("deleted_at", null)
          .eq("group_id", groupId)
          .order("expense_date", { ascending: false })
          .order("created_at", { ascending: false })
          .limit(1),
        supabase
          .from("settlements")
          .select("*")
          .eq("group_id", groupId)
          .order("settled_at", { ascending: false })
          .limit(1),
      ]);
    notifications = notificationsRows;
    latestExpenseAt = expensesRows[0]?.created_at ?? null;
    latestSettlementAt = settlementsRows[0]?.settled_at ?? null;
  } else {
    const [notificationsRows, expensesRows] = await Promise.all([
      notificationsQuery,
      supabase
        .from(EXPENSE_TABLE.EXPENSES)
        .select("*")
        .is("deleted_at", null)
        .order("expense_date", { ascending: false })
        .order("created_at", { ascending: false })
        .limit(1),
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
