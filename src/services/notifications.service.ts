import type {
  ListNotificationsOutput,
  ListNotificationsRequest,
  MarkNotificationsReadOutput,
  MarkNotificationsReadRequest,
} from "@/dto/notifications";
import {
  InternalServerError,
  ServiceUnavailableError,
  UnauthorizedError,
} from "@/lib/errors";
import type { NotificationInsert } from "@/types";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export async function listNotifications(
  request: ListNotificationsRequest = {},
): Promise<ListNotificationsOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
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
    throw new InternalServerError(
      error.message || "Failed to load notifications.",
      "SERVER_ERROR",
    );
  }

  const notifications = data ?? [];
  const unreadCount = notifications.filter((item) => !item.is_read).length;

  return {
    notifications,
    unreadCount,
  };
}

export async function getUnreadNotificationCount(): Promise<{
  unreadCount: number;
}> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
  }

  const { count, error } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);

  if (error) {
    throw new InternalServerError(
      error.message || "Failed to count unread notifications.",
      "SERVER_ERROR",
    );
  }

  return {
    unreadCount: count ?? 0,
  };
}

export async function markNotificationsRead(
  request: MarkNotificationsReadRequest = {},
): Promise<MarkNotificationsReadOutput> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    throw new UnauthorizedError("Authentication required.", "UNAUTHORIZED");
  }

  let ids: string[] | null = null;
  if (request.ids !== undefined) {
    ids = request.ids
      .filter((id): id is string => typeof id === "string" && id.trim().length > 0)
      .map((id) => id.trim());

    if (ids.length === 0) {
      return { updatedCount: 0 };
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
    throw new InternalServerError(
      error.message || "Failed to update notifications.",
      "SERVER_ERROR",
    );
  }

  return {
    updatedCount: ids?.length ?? 0,
  };
}

export async function insertNotifications(
  rows: NotificationInsert[],
): Promise<{ insertedCount: number }> {
  if (rows.length === 0) {
    return { insertedCount: 0 };
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SERVICE_UNAVAILABLE",
    );
  }

  const { error } = await supabase.from("notifications").insert(rows);
  if (error) {
    throw new InternalServerError(
      error.message || "Failed to insert notifications.",
      "SERVER_ERROR",
    );
  }

  return { insertedCount: rows.length };
}
