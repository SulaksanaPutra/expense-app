import { sessionService } from "@/services/session.service";
import type { GroupDebt } from "@/types";

async function listByGroup(groupId: string): Promise<GroupDebt[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_debts")
    .select("*")
    .eq("group_id", groupId)
    .order("amount_cents", { ascending: false });
}

async function listByGroups(groupIds: string[]): Promise<GroupDebt[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_debts")
    .select("*")
    .in("group_id", uniqueIds)
    .order("amount_cents", { ascending: false });
}

export const groupDebtsService = {
  listByGroup,
  listByGroups,
};
