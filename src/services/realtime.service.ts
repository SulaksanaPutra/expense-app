import type { ActionResult, IsoDateString, Uuid } from "@/dto/common";
import type { Notification } from "@/types";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export interface PollRealtimeEventsRequest {
  groupId?: Uuid;
  since?: IsoDateString | null;
}

export interface PollRealtimeEventsOutput {
  cursor: IsoDateString;
  notifications: Notification[];
  unreadCount: number;
  ledgerUpdatedAt: IsoDateString | null;
  hasChanges: boolean;
  serverTime: IsoDateString;
  groupId?: Uuid;
}

function maxIsoTimestamp(
  timestamps: Array<string | null | undefined>,
): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const ts of timestamps) {
    if (!ts) continue;
    const ms = Date.parse(ts);
    if (!Number.isNaN(ms) && ms > bestMs) {
      bestMs = ms;
      best = ts;
    }
  }
  return best;
}

export async function pollRealtimeEvents(
  request: PollRealtimeEventsRequest = {},
): Promise<ActionResult<PollRealtimeEventsOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const rawGroupId = request.groupId?.trim() ?? "";
  const groupId =
    rawGroupId.length > 0 && rawGroupId !== "all" ? rawGroupId : undefined;
  const since = request.since?.trim() || null;

  const { data: notifRows, error: notifError } = await supabase
    .from("notifications")
    .select(
      "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(30);

  if (notifError) {
    return {
      ok: false,
      status: 500,
      code: "INTERNAL_ERROR",
      error: notifError.message || "Failed to load realtime events.",
    };
  }

  const notifications = notifRows ?? [];

  let latestExpenseAt: string | null = null;
  let latestSettlementAt: string | null = null;

  try {
    let expQuery = supabase
      .from("expenses")
      .select("created_at")
      .order("created_at", { ascending: false })
      .limit(1);
    if (groupId) {
      expQuery = expQuery.eq("group_id", groupId);
    }
    const { data: expRows } = await expQuery;
    if (Array.isArray(expRows) && expRows[0]?.created_at) {
      latestExpenseAt = String(expRows[0].created_at);
    }
  } catch {
    // Non-fatal if expenses cursor query is unavailable.
  }

  try {
    let setQuery = supabase
      .from("settlements")
      .select("settled_at")
      .order("settled_at", { ascending: false })
      .limit(1);
    if (groupId) {
      setQuery = setQuery.eq("group_id", groupId);
    }
    const { data: setRows } = await setQuery;
    if (Array.isArray(setRows) && setRows[0]?.settled_at) {
      latestSettlementAt = String(setRows[0].settled_at);
    }
  } catch {
    // Non-fatal if settlements cursor query is unavailable.
  }

  const latestNotifAt = notifications[0]?.created_at ?? null;
  const ledgerUpdatedAt = maxIsoTimestamp([latestExpenseAt, latestSettlementAt]);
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
    ok: true,
    data: {
      cursor,
      notifications,
      unreadCount,
      ledgerUpdatedAt,
      hasChanges,
      serverTime,
      ...(groupId ? { groupId } : {}),
    },
  };
}
