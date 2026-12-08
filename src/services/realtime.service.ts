import type {
  PollRealtimeEventsOutput,
  PollRealtimeEventsRequest,
} from "@/dto/realtime";
import type { Notification } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

function maxIsoTimestamp(
  timestamps: Array<string | null | undefined>,
): string | null {
  return timestamps.reduce<{ best: string | null; bestMs: number }>(
    (acc, ts) => {
      if (!ts) return acc;
      const ms = Date.parse(ts);
      if (!Number.isNaN(ms) && ms > acc.bestMs) {
        return { best: ts, bestMs: ms };
      }
      return acc;
    },
    { best: null, bestMs: -Infinity },
  ).best;
}

async function pollEvents(
  userId: string,
  request: PollRealtimeEventsRequest = {},
  context?: {
    notifications?: Notification[];
    latestExpenseAt?: string | null;
    latestSettlementAt?: string | null;
  },
): Promise<PollRealtimeEventsOutput> {
  const rawGroupId = request.groupId?.trim() ?? "";
  const groupId =
    rawGroupId.length > 0 && rawGroupId !== ALL_GROUPS_VALUE
      ? rawGroupId
      : undefined;
  const since = request.since?.trim() || null;

  const notifications = context?.notifications ?? [];
  const latestNotifAt = notifications[0]?.created_at ?? null;
  const ledgerUpdatedAt = maxIsoTimestamp([
    context?.latestExpenseAt ?? null,
    context?.latestSettlementAt ?? null,
  ]);
  const serverTime = new Date().toISOString();
  const cursor =
    maxIsoTimestamp([latestNotifAt, ledgerUpdatedAt]) ?? serverTime;

  const sinceMs = since ? Date.parse(since) : NaN;
  const cursorMs = Date.parse(cursor);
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

function mintChannel(
  userId: string,
  groupId?: string,
): {
  channel: string;
  userId: string;
  groupId: string | null;
  issuedAt: string;
} {
  const normalizedGroupId =
    groupId && groupId !== ALL_GROUPS_VALUE ? groupId : null;
  return {
    channel: normalizedGroupId
      ? `ledger:group:${normalizedGroupId}`
      : `ledger:user:${userId}`,
    userId,
    groupId: normalizedGroupId,
    issuedAt: new Date().toISOString(),
  };
}

export const realtimeService = {
  pollEvents,
  mintChannel,
};
