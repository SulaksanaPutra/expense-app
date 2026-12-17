import type { createWrappedClient } from "@/lib/supabase/server";
import type { GroupSetting } from "@/types";

export async function queryGroupSettingsByGroup(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
): Promise<GroupSetting> {
  return supabase.from("group_settings").select("*").eq("group_id", groupId).single();
}
