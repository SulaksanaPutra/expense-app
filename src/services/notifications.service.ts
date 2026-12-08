import type { ActionResult } from "@/dto/common";
import type {
  ListNotificationsOutput,
  ListNotificationsRequest,
  MarkNotificationsReadOutput,
  MarkNotificationsReadRequest,
} from "@/dto/notifications";
import type { NotificationInsert } from "@/types";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export async function listNotifications(
  request: ListNotificationsRequest = {},
): Promise<ActionResult<ListNotificationsOutput>> {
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

  const rawLimit =
    typeof request.limit === "number" && Number.isFinite(request.limit)
      ? Math.trunc(request.limit)
      : 30;
  const limit = Math.min(Math.max(rawLimit, 1), 100);

  let query = supabase
    .from("notifications")
    .select(
      "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (request.unreadOnly) {
    query = query.eq("is_read", false);
  }

  const { data, error } = await query;
  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Failed to load notifications.",
    };
  }

  const notifications = data ?? [];
  const unreadCount = notifications.filter((item) => !item.is_read).length;

  return {
    ok: true,
    data: {
      notifications,
      unreadCount,
    },
  };
}

export async function getUnreadNotificationCount(): Promise<
  ActionResult<{ unreadCount: number }>
> {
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

  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Failed to count unread notifications.",
    };
  }

  return {
    ok: true,
    data: {
      unreadCount: count ?? 0,
    },
  };
}

export async function markNotificationsRead(
  request: MarkNotificationsReadRequest = {},
): Promise<ActionResult<MarkNotificationsReadOutput>> {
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

  let ids: string[] | null = null;
  if (request.ids !== undefined) {
    ids = request.ids
      .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      .map((id) => id.trim());

    if (ids.length === 0) {
      return {
        ok: true,
        data: { updatedCount: 0 },
      };
    }
  }

  let query = supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", userId)
    .eq("is_read", false);

  if (ids && ids.length > 0) {
    query = query.in("id", ids);
  }

  const { error } = await query;
  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Failed to update notifications.",
    };
  }

  return {
    ok: true,
    data: {
      updatedCount: ids?.length ?? 0,
    },
  };
}

export async function insertNotifications(
  rows: NotificationInsert[],
): Promise<ActionResult<{ insertedCount: number }>> {
  if (rows.length === 0) {
    return {
      ok: true,
      data: { insertedCount: 0 },
    };
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const { error } = await supabase.from("notifications").insert(rows);
  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Failed to insert notifications.",
    };
  }

  return {
    ok: true,
    data: { insertedCount: rows.length },
  };
}
