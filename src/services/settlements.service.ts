import type {
  ListSettlementsOutput,
  ListSettlementsRequest,
} from "@/dto/settlements";
import { getPaginationRange } from "@/lib/api/pagination";
import { authSession } from "@/lib/auth/session";
import type { Settlement } from "@/types";
import { isValidCycleSlug } from "@/utils/cycles";

async function list(
  request: ListSettlementsRequest,
): Promise<ListSettlementsOutput> {
  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(request);

  let query = supabase
    .from("settlements")
    .select("*", { count: "exact" })
    .order("settled_at", { ascending: false });

  if (request.groupId) {
    query = query.eq("group_id", request.groupId);
  } else if (request.groupIds && request.groupIds.length > 0) {
    query = query.in("group_id", Array.from(new Set(request.groupIds)));
  }

  if (request.cycleSlug && isValidCycleSlug(request.cycleSlug)) {
    const [yearStr, monthStr] = request.cycleSlug.split("-");
    const year = Number.parseInt(yearStr, 10);
    const monthIdx = Number.parseInt(monthStr, 10) - 1;
    const startIso = new Date(
      Date.UTC(year, monthIdx, 1, 0, 0, 0, 0),
    ).toISOString();
    const endIso = new Date(
      Date.UTC(year, monthIdx + 1, 1, 0, 0, 0, 0),
    ).toISOString();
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
  const supabase = await authSession.getClient();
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
