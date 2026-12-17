import type { createWrappedClient } from "@/lib/supabase/server";
import type { Settlement } from "@/types";

export async function querySettlementsByGroup(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupId: string,
  options: { startIso?: string; endIso?: string; limit?: number } = {},
): Promise<Settlement[]> {
  let query = supabase.from("settlements").select("*").eq("group_id", groupId).order("settled_at", { ascending: false });
  if (options.startIso !== undefined) query = query.gte("settled_at", options.startIso);
  if (options.endIso !== undefined) query = query.lt("settled_at", options.endIso);
  if (options.limit !== undefined) query = query.limit(options.limit);
  return query;
}
