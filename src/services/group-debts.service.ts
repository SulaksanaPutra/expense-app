import { RecordNotFoundError } from "@/lib/errors";
import { authSession } from "@/lib/auth/session";
import type { GroupDebt } from "@/types";

async function listByGroup(groupId: string): Promise<GroupDebt[]> {
  const supabase = await authSession.getClient();
  return supabase
    .from("group_debts")
    .select("*")
    .eq("group_id", groupId)
    .order("amount_cents", { ascending: false });
}

async function listByGroups(groupIds: string[]): Promise<GroupDebt[]> {
  const uniqueIds = Array.from(new Set(groupIds));
  const supabase = await authSession.getClient();
  return supabase
    .from("group_debts")
    .select("*")
    .in("group_id", uniqueIds)
    .order("amount_cents", { ascending: false });
}

async function findByGroups(groupIds: string[]): Promise<GroupDebt[]> {
  try {
    return await listByGroups(groupIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

export const groupDebtsService = {
  listByGroup,
  listByGroups,
  findByGroups,
};
