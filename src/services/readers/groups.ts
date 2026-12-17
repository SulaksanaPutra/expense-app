import type { createWrappedClient } from "@/lib/supabase/server";
import type { Group } from "@/types";

export async function queryGroups(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  limit?: number,
): Promise<Group[]> {
  const query = supabase.from("groups").select("*").order("created_at", { ascending: true });
  return limit !== undefined ? query.limit(limit) : query;
}

export async function queryGroupById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
): Promise<Group> {
  return supabase.from("groups").select("*").eq("id", groupId).single();
}

export async function queryGroupBySlug(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  slug: string,
): Promise<Group> {
  return supabase.from("groups").select("*").eq("slug", slug).single();
}

export async function queryGroupsByIds(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupIds: string[],
): Promise<Group[]> {
  const uniqueIds = Array.from(new Set(groupIds.filter(Boolean)));
  return supabase.from("groups").select("*").in("id", uniqueIds).order("created_at", { ascending: true });
}
