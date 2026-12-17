import type { ListSettlementsOutput, ListSettlementsRequest } from "@/dto/settlements";
import { getPaginationRange } from "@/lib/api/pagination";
import { requireGroup } from "@/lib/security/ledger-guards";
import { queryGroupById } from "@/services/readers/groups";
import { sessionService } from "@/services/session.service";
import type { Group, Settlement } from "@/types";
import { isValidCycleSlug } from "@/utils/cycles";

async function list(
  request: ListSettlementsRequest,
): Promise<ListSettlementsOutput> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);

  let query = supabase
    .from("settlements")
    .select("*", { count: "exact" })
    .eq("group_id", request.groupId)
    .order("settled_at", { ascending: false });

  if (request.cycleSlug && isValidCycleSlug(request.cycleSlug)) {
    const [yearStr, monthStr] = request.cycleSlug.split("-");
    const year = Number.parseInt(yearStr, 10);
    const monthIdx = Number.parseInt(monthStr, 10) - 1;
    const startIso = new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0)).toISOString();
    const endIso = new Date(Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0)).toISOString();
    query = query.gte("settled_at", startIso).lt("settled_at", endIso);
  }

  const { data, count } = await query.range(from, to);
  return {
    settlements: data,
    totalCount: count ?? data.length,
  };
}

async function getById(
  settlementId: string,
  groupId?: string,
): Promise<Settlement> {
  const supabase = await sessionService.getClient();
  let query = supabase.from("settlements").select("*").eq("id", settlementId);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

async function getGroupById(groupId: string): Promise<Group> {
  return requireGroup(async () => {
    const supabase = await sessionService.getClient();
    return queryGroupById(supabase, groupId);
  });
}

export const settlementsService = {
  list,
  getById,
  getGroupById,
};
