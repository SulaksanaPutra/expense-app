import { authSession } from "@/lib/auth/session";
import { BILLING_CYCLE_STATUS, type BillingCycle } from "@/types";

async function listByGroup(groupId: string): Promise<BillingCycle[]> {
  const supabase = await authSession.getClient();
  return supabase
    .from("billing_cycles")
    .select("*")
    .eq("group_id", groupId)
    .order("period_start", { ascending: false });
}

async function getById(
  cycleId: string,
  groupId?: string,
): Promise<BillingCycle> {
  const supabase = await authSession.getClient();
  let query = supabase.from("billing_cycles").select("*").eq("id", cycleId);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

async function getOpenByGroup(groupId: string): Promise<BillingCycle> {
  const supabase = await authSession.getClient();
  return supabase
    .from("billing_cycles")
    .select("*")
    .eq("group_id", groupId)
    .eq("status", BILLING_CYCLE_STATUS.OPEN)
    .order("period_start", { ascending: false })
    .limit(1)
    .single();
}

async function listByGroups(groupIds: string[]): Promise<BillingCycle[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  const supabase = await authSession.getClient();
  return supabase
    .from("billing_cycles")
    .select("*")
    .in("group_id", uniqueIds)
    .order("period_start", { ascending: false });
}

export const billingCyclesService = {
  listByGroup,
  listByGroups,
  getById,
  getOpenByGroup,
};
