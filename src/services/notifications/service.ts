import type { ActionResult } from "@/dto/common";
import type {
  ListNotificationsInput,
  ListNotificationsOutput,
  MarkNotificationsReadInput,
  MarkNotificationsReadOutput,
} from "@/dto/notifications";
import type { createClient } from "@/lib/supabase/server";
import {
  mapNotificationEntityToResource,
  type NotificationDbRow,
} from "./mapper";

export type NotificationsSupabaseClient = Awaited<ReturnType<typeof createClient>>;

const DEFAULT_NOTIFICATION_LIMIT = 30;
const MAX_NOTIFICATION_LIMIT = 100;

export async function listNotifications(
  supabase: NotificationsSupabaseClient,
  input: ListNotificationsInput,
): Promise<ActionResult<ListNotificationsOutput>> {
  const rawLimit = input.limit ?? DEFAULT_NOTIFICATION_LIMIT;
  const limit = Number.isFinite(rawLimit)
    ? Math.max(1, Math.min(MAX_NOTIFICATION_LIMIT, Math.trunc(rawLimit)))
    : DEFAULT_NOTIFICATION_LIMIT;

  let query = supabase
    .from("notifications")
    .select(
      "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
    )
    .eq("user_id", input.actorUserId);

  if (input.unreadOnly) {
    query = query.eq("is_read", false);
  }

  const { data, error } = await query
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    return {
      ok: false,
      error: error.message || "Failed to load notifications.",
      status: 500,
    };
  }

  const rows = (data ?? []) as NotificationDbRow[];
  const notifications = rows.map(mapNotificationEntityToResource);
  const unreadCount = notifications.filter((n) => !n.isRead).length;

  return {
    ok: true,
    data: {
      notifications,
      unreadCount,
    },
  };
}

export async function markNotificationsRead(
  supabase: NotificationsSupabaseClient,
  input: MarkNotificationsReadInput,
): Promise<ActionResult<MarkNotificationsReadOutput>> {
  const hasIdsField = input.ids !== undefined;
  const normalizedIds = Array.isArray(input.ids)
    ? input.ids.filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      )
    : [];

  if (hasIdsField && normalizedIds.length === 0) {
    return {
      ok: true,
      data: { updatedCount: 0 },
    };
  }

  let query = supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", input.actorUserId)
    .eq("is_read", false);

  if (normalizedIds.length > 0) {
    query = query.in("id", normalizedIds);
  }

  const { data, error } = await query.select("id");

  if (error) {
    return {
      ok: false,
      error: error.message || "Failed to update notifications.",
      status: 500,
    };
  }

  return {
    ok: true,
    data: {
      updatedCount: Array.isArray(data) ? data.length : 0,
    },
  };
}
