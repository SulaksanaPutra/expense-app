import type { createWrappedClient } from "@/lib/supabase/server";
import {
  COMMON_DB_SELECT,
  USER_SETTINGS_COLUMN,
  USER_SETTINGS_TABLE,
  type UserSetting,
} from "@/types";

export async function queryUserSettingsByUserId(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<UserSetting> {
  return supabase.from(USER_SETTINGS_TABLE.USER_SETTINGS).select(COMMON_DB_SELECT.ALL).eq(USER_SETTINGS_COLUMN.USER_ID, userId).single();
}
