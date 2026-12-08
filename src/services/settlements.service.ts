import type { ListSettlementsOutput, ListSettlementsRequest } from "@/dto/settlements";
import { getPaginationRange } from "@/lib/pagination";
import { sessionService } from "@/services/session.service";
import type { Settlement } from "@/types";
import { isValidCycleSlug } from "@/utils/cycles";

function resolveCycleWindowBounds(cycleSlug: string): {
  startIso: string;
  endIso: string;
} {
  const [yearStr, monthStr] = cycleSlug.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  return {
    startIso: new Date(Date.UTC(year, monthIdx, 1, 0, 0, 0, 0)).toISOString(),
    endIso: new Date(Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0)).toISOString(),
  };
}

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
    const { startIso, endIso } = resolveCycleWindowBounds(request.cycleSlug);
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

export const settlementsService = {
  list,
  getById,
};
