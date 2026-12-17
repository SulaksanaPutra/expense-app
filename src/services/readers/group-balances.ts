import type { createWrappedClient } from "@/lib/supabase/server";
import type { GroupBalance } from "@/types";

export async function queryGroupBalancesByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
): Promise<GroupBalance[]> {
  return supabase.from("group_balances").select("*").eq("user_id", userId).order("group_id", { ascending: true });
}
