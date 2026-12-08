import { NextResponse, type NextRequest } from "next/server";
import type { ApiResponse } from "@/dto/common";
import type { NotificationResource } from "@/dto/notifications";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createClient } from "@/lib/supabase/server";

export interface RealtimeSyncPayload {
  cursor: string;
  notifications: NotificationResource[];
  unreadCount: number;
  ledgerUpdatedAt: string | null;
  hasChanges: boolean;
}

export type RealtimeSyncResponse = ApiResponse<
  RealtimeSyncPayload,
  { serverTime: string; groupId?: string }
>;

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

export async function GET(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SERVICE_UNAVAILABLE",
    });
  }

  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return errorResponse("Authentication required.", 401, {
      code: "UNAUTHORIZED",
    });
  }

  const searchParams = request.nextUrl?.searchParams;
  const rawGroupId = searchParams?.get("groupId")?.trim() ?? "";
  const groupId =
    rawGroupId.length > 0 && rawGroupId !== "all" ? rawGroupId : undefined;
  const since = searchParams?.get("since")?.trim() || null;

  const { data: notifRows, error: notifError } = await supabase
    .from("notifications")
    .select(
      "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
    )
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(30);

  if (notifError) {
    return errorResponse(
      notifError.message || "Failed to load realtime events.",
      500,
      { code: "INTERNAL_ERROR" },
    );
  }

  const notifications: NotificationResource[] = (notifRows ?? []).map(
    (row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      description: row.description,
      deltaCents: row.delta_cents,
      currency: row.currency,
      href: row.href,
      isRead: Boolean(row.is_read),
      unread: !row.is_read,
      timestamp: row.created_at,
      createdAt: row.created_at,
      groupId: row.group_id,
      actorId: row.actor_id,
      expenseId: row.expense_id,
      revisionId: row.revision_id,
    }),
  );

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

  const latestNotifAt = notifications[0]?.createdAt ?? null;
  const ledgerUpdatedAt = maxIsoTimestamp([latestExpenseAt, latestSettlementAt]);
  const nowIso = new Date().toISOString();
  const cursor =
    maxIsoTimestamp([latestNotifAt, ledgerUpdatedAt]) ?? nowIso;

  const sinceMs = since ? Date.parse(since) : NaN;
  const cursorMs = Date.parse(cursor);
  const hasChanges =
    Boolean(since) &&
    !Number.isNaN(sinceMs) &&
    !Number.isNaN(cursorMs) &&
    cursorMs > sinceMs;

  const unreadCount = notifications.filter((item) => !item.isRead).length;

  const payload: RealtimeSyncPayload = {
    cursor,
    notifications,
    unreadCount,
    ledgerUpdatedAt,
    hasChanges,
  };

  const wantsSse =
    request.headers.get("accept")?.includes("text/event-stream") ||
    searchParams?.get("stream") === "1";

  if (wantsSse) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const sendEvent = (eventName: string, data: unknown) => {
          controller.enqueue(
            encoder.encode(
              `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`,
            ),
          );
        };

        sendEvent("sync", {
          data: payload,
          meta: { serverTime: nowIso, ...(groupId ? { groupId } : {}) },
        });

        const heartbeatTimer = setInterval(() => {
          try {
            controller.enqueue(encoder.encode(": heartbeat\n\n"));
          } catch {
            clearInterval(heartbeatTimer);
          }
        }, 25000);

        const onAbort = () => {
          clearInterval(heartbeatTimer);
          try {
            controller.close();
          } catch {
            // Stream already closed.
          }
        };

        if (request.signal.aborted) {
          onAbort();
        } else {
          request.signal.addEventListener("abort", onAbort, { once: true });
        }
      },
    });

    return new NextResponse(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const response = okResponse(payload, {
    serverTime: nowIso,
    ...(groupId ? { groupId } : {}),
  });
  response.headers.set("Cache-Control", "no-store");
  return response;
}
