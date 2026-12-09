import { sessionService } from "@/services/session.service";
import type { GroupCycleSummary } from "@/types";

async function list(
  groupId: string,
  filters: { cycleSlug?: string } = {},
): Promise<GroupCycleSummary[]> {
  const supabase = await sessionService.getClient();
  let query = supabase
    .from("group_cycle_summaries")
    .select("*")
    .eq("group_id", groupId);

  if (filters.cycleSlug) {
    query = query.eq("cycle_slug", filters.cycleSlug);
  }

  return query.order("cycle_slug", { ascending: false });
}

export const groupCycleSummariesService = {
  list,
};
