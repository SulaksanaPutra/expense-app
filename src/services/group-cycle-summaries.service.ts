import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import type { GroupCycleSummary } from "@/types";

async function list(
  groupId: string,
  filters: { cycleSlug?: string } = {},
): Promise<GroupCycleSummary[]> {
  const supabase = await authSession.getClient();
  let query = supabase
    .from("group_cycle_summaries")
    .select("*")
    .eq("group_id", groupId);

  if (filters.cycleSlug) {
    query = query.eq("cycle_slug", filters.cycleSlug);
  }

  return (
    (await loadOptionalRecord(() =>
      query.order("cycle_slug", { ascending: false }),
    )) ?? []
  );
}

async function listByGroups(
  groupIds: string[],
  filters: { cycleSlug?: string } = {},
): Promise<GroupCycleSummary[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  const supabase = await authSession.getClient();
  let query = supabase
    .from("group_cycle_summaries")
    .select("*")
    .in("group_id", uniqueIds);

  if (filters.cycleSlug) {
    query = query.eq("cycle_slug", filters.cycleSlug);
  }

  return (
    (await loadOptionalRecord(() =>
      query.order("cycle_slug", { ascending: false }),
    )) ?? []
  );
}

export const groupCycleSummariesService = {
  list,
  listByGroups,
};
