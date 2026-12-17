import type { createWrappedClient } from "@/lib/supabase/server";
import {
  NOTIFICATIONS_COLUMN,
  NOTIFICATIONS_SELECT,
  NOTIFICATIONS_TABLE,
  type Notification,
} from "@/types";

export async function queryNotificationsByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
  options: { limit?: number; rangeEnd?: number } = {},
): Promise<Notification[]> {
  const base = supabase.from(NOTIFICATIONS_TABLE.NOTIFICATIONS).select(NOTIFICATIONS_SELECT.LIST).eq(NOTIFICATIONS_COLUMN.USER_ID, userId).order(NOTIFICATIONS_COLUMN.CREATED_AT, { ascending: false });
  if (options.rangeEnd !== undefined) return base.range(0, options.rangeEnd);
  if (options.limit !== undefined) return base.limit(options.limit);
  return base;
}
