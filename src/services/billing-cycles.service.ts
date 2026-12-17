import { requireGroup } from "@/lib/security/ledger-guards";
import { queryGroupById } from "@/services/readers/groups";
import { sessionService } from "@/services/session.service";
import { BILLING_CYCLE_STATUS, type BillingCycle, type Group } from "@/types";

async function listByGroup(groupId: string): Promise<BillingCycle[]> {
  const supabase = await sessionService.getClient();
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
  const supabase = await sessionService.getClient();
  let query = supabase.from("billing_cycles").select("*").eq("id", cycleId);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

async function getOpenByGroup(groupId: string): Promise<BillingCycle> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("billing_cycles")
    .select("*")
    .eq("group_id", groupId)
    .eq("status", BILLING_CYCLE_STATUS.OPEN)
    .order("period_start", { ascending: false })
    .limit(1)
    .single();
}

async function getGroupById(groupId: string): Promise<Group> {
  return requireGroup(async () => {
    const supabase = await sessionService.getClient();
    return queryGroupById(supabase, groupId);
  });
}

export const billingCyclesService = {
  listByGroup,
  getById,
  getOpenByGroup,
  getGroupById,
};
