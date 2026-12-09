import type { PaginationRequest } from "@/dto/common";
import type {
  ListNotificationsOutput,
  ListNotificationsRequest,
  MarkNotificationsReadOutput,
  MarkNotificationsReadRequest,
} from "@/dto/notifications";
import { getPaginationRange } from "@/lib/pagination";
import { sessionService } from "@/services/session.service";
import type { Notification, NotificationInsert } from "@/types";

async function list(
  userId: string,
  request: ListNotificationsRequest & PaginationRequest = {},
): Promise<ListNotificationsOutput & { totalCount: number }> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(
    {
      page: request.page,
      pageSize: request.pageSize ?? request.limit,
    },
    { defaultPageSize: 30, maxPageSize: 100 },
  );

  let query = supabase
    .from("notifications")
    .select(
      "id, user_id, group_id, actor_id, expense_id, revision_id, type, title, description, delta_cents, currency, href, is_read, created_at",
      { count: "exact" },
    )
    .eq("user_id", userId)
    .order("created_at", { ascending: false });

  if (request.unreadOnly) {
    query = query.eq("is_read", false);
  }

  const { data, count } = await query.range(from, to);
  const notifications = data as Notification[];
  const unreadCount = notifications.filter((item) => !item.is_read).length;

  return {
    notifications,
    unreadCount,
    totalCount: count ?? notifications.length,
  };
}

async function getUnreadCount(
  userId: string,
): Promise<{ unreadCount: number }> {
  const supabase = await sessionService.getClient();
  const { count } = await supabase
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("is_read", false);

  return {
    unreadCount: count ?? 0,
  };
}

async function markRead(
  userId: string,
  request: MarkNotificationsReadRequest = {},
): Promise<MarkNotificationsReadOutput> {
  let ids: string[] | null = null;
  if (request.ids !== undefined) {
    ids = request.ids
      .filter(
        (id): id is string => typeof id === "string" && id.trim().length > 0,
      )
      .map((id) => id.trim());
  }

  const supabase = await sessionService.getClient();
  let query = supabase
    .from("notifications")
    .update({ is_read: true })
    .eq("user_id", userId)
    .eq("is_read", false);

  if (ids !== null) {
    query = query.in("id", ids);
  }

  const updated = await query.select("id");
  return {
    updatedCount: Array.isArray(updated) ? updated.length : (ids?.length ?? 0),
  };
}

async function insertMany(
  rows: NotificationInsert[],
): Promise<{ insertedCount: number }> {
  const supabase = await sessionService.getClient();
  await supabase.from("notifications").insert(rows);

  return { insertedCount: rows.length };
}

export const notificationsService = {
  list,
  getUnreadCount,
  markRead,
  insertMany,
};
