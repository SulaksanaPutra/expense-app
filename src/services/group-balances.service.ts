import { sessionService } from "@/services/session.service";
import type { GroupBalance } from "@/types";

async function listByGroup(groupId: string): Promise<GroupBalance[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_balances")
    .select("*")
    .eq("group_id", groupId)
    .order("user_id", { ascending: true });
}

async function listByUser(userId: string): Promise<GroupBalance[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_balances")
    .select("*")
    .eq("user_id", userId)
    .order("group_id", { ascending: true });
}

async function listByGroups(groupIds: string[]): Promise<GroupBalance[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_balances")
    .select("*")
    .in("group_id", uniqueIds)
    .order("group_id", { ascending: true });
}

export const groupBalancesService = {
  listByGroup,
  listByUser,
  listByGroups,
};
