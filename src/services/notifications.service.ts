import type { PaginationRequest } from "@/dto/common";
import type {
  ListNotificationsOutput,
  ListNotificationsRequest,
  MarkNotificationsReadOutput,
  MarkNotificationsReadRequest,
} from "@/dto/notifications";
import { getPaginationRange } from "@/lib/api/pagination";
import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import {
  COMMON_DB_COUNT,
  NOTIFICATIONS_COLUMN,
  NOTIFICATIONS_SELECT,
  NOTIFICATIONS_TABLE,
  type Notification,
  type NotificationInsert,
} from "@/types";

async function list(
  userId: string,
  request: ListNotificationsRequest & PaginationRequest = {},
): Promise<ListNotificationsOutput & { totalCount: number }> {
  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(
    {
      page: request.page,
      pageSize: request.pageSize ?? request.limit,
    },
    { defaultPageSize: 30, maxPageSize: 100 },
  );

  let query = supabase
    .from(NOTIFICATIONS_TABLE.NOTIFICATIONS)
    .select(NOTIFICATIONS_SELECT.LIST, { count: COMMON_DB_COUNT.EXACT })
    .eq(NOTIFICATIONS_COLUMN.USER_ID, userId)
    .order(NOTIFICATIONS_COLUMN.CREATED_AT, { ascending: false });

  if (request.unreadOnly) {
    query = query.eq(NOTIFICATIONS_COLUMN.IS_READ, false);
  }

  const result = await loadOptionalRecord(() => query.range(from, to));
  const notifications = (result?.data ?? []) as Notification[];
  const unreadCount = notifications.filter((item) => !item.is_read).length;

  return {
    notifications,
    unreadCount,
    totalCount: result?.count ?? notifications.length,
  };
}

async function getUnreadCount(
  userId: string,
): Promise<{ unreadCount: number }> {
  const supabase = await authSession.getClient();
  const { count } = await supabase
    .from(NOTIFICATIONS_TABLE.NOTIFICATIONS)
    .select(NOTIFICATIONS_SELECT.ID, {
      count: COMMON_DB_COUNT.EXACT,
      head: true,
    })
    .eq(NOTIFICATIONS_COLUMN.USER_ID, userId)
    .eq(NOTIFICATIONS_COLUMN.IS_READ, false);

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

  const supabase = await authSession.getClient();
  let query = supabase
    .from(NOTIFICATIONS_TABLE.NOTIFICATIONS)
    .update({ is_read: true })
    .eq(NOTIFICATIONS_COLUMN.USER_ID, userId)
    .eq(NOTIFICATIONS_COLUMN.IS_READ, false);

  if (ids !== null) {
    query = query.in(NOTIFICATIONS_COLUMN.ID, ids);
  }

  const updated = await query.select(NOTIFICATIONS_SELECT.ID);
  return {
    updatedCount: Array.isArray(updated) ? updated.length : (ids?.length ?? 0),
  };
}

async function insertMany(
  rows: NotificationInsert[],
): Promise<{ insertedCount: number }> {
  const supabase = await authSession.getClient();
  await supabase.from(NOTIFICATIONS_TABLE.NOTIFICATIONS).insert(rows);

  return { insertedCount: rows.length };
}

export const notificationsService = {
  list,
  getUnreadCount,
  markRead,
  insertMany,
};
