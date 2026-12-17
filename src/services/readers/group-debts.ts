import type { createWrappedClient } from "@/lib/supabase/server";
import type { GroupDebt } from "@/types";

export async function queryGroupDebtsByGroups(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  groupIds: string[],
): Promise<GroupDebt[]> {
  return supabase.from("group_debts").select("*").in("group_id", Array.from(new Set(groupIds))).order("amount_cents", { ascending: false });
}
