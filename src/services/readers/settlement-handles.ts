import type { createWrappedClient } from "@/lib/supabase/server";
import type { SettlementHandle } from "@/types";

export async function querySettlementHandlesByUser(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  userId: string,
  limit?: number,
): Promise<SettlementHandle[]> {
  const base = supabase
    .from("settlement_handles")
    .select("*")
    .eq("user_id", userId)
    .order("is_default", { ascending: false })
    .order("created_at", { ascending: true });
  return limit !== undefined ? base.limit(limit) : base;
}
