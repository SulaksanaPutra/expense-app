import type { createWrappedClient } from "@/lib/supabase/server";
import type { GroupMember } from "@/types";

export async function queryGroupMembersByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<GroupMember[]> {
  return supabase.from("group_members").select("*").eq("user_id", userId).order("joined_at", { ascending: true });
}

export async function queryGroupMembersByGroup(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
  limit?: number,
): Promise<GroupMember[]> {
  const query = supabase.from("group_members").select("*").eq("group_id", groupId).order("joined_at", { ascending: true });
  return limit !== undefined ? query.limit(limit) : query;
}
