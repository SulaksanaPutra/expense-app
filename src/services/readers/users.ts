import type { createWrappedClient } from "@/lib/supabase/server";
import { COMMON_DB_SELECT, USERS_COLUMN, USERS_TABLE, type User } from "@/types";

export async function queryUserById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<User> {
  return supabase.from(USERS_TABLE.USERS).select(COMMON_DB_SELECT.ALL).eq(USERS_COLUMN.ID, userId).single();
}

export async function queryUsersByIds(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userIds: string[],
): Promise<User[]> {
  const uniqueIds = Array.from(new Set(userIds));
  return supabase.from(USERS_TABLE.USERS).select(COMMON_DB_SELECT.ALL).in(USERS_COLUMN.ID, uniqueIds);
}
