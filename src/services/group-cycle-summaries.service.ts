import { sessionService } from "@/services/session.service";
import type { GroupCycleSummary } from "@/types";

async function listByGroup(groupId: string): Promise<GroupCycleSummary[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_cycle_summaries")
    .select("*")
    .eq("group_id", groupId)
    .order("cycle_slug", { ascending: false });
}

async function getByGroupAndCycle(
  groupId: string,
  cycleSlug: string,
): Promise<GroupCycleSummary> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_cycle_summaries")
    .select("*")
    .eq("group_id", groupId)
    .eq("cycle_slug", cycleSlug)
    .single();
}

export const groupCycleSummariesService = {
  listByGroup,
  getByGroupAndCycle,
};
