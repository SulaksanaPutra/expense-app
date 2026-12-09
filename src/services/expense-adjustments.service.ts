import { sessionService } from "@/services/session.service";
import type { ExpenseAdjustment } from "@/types";

async function list(
  groupId: string,
  filters: { expenseId?: string } = {},
): Promise<ExpenseAdjustment[]> {
  const supabase = await sessionService.getClient();
  let query = supabase
    .from("expense_adjustments")
    .select("*")
    .eq("group_id", groupId);

  if (filters.expenseId) {
    query = query.eq("expense_id", filters.expenseId);
  }

  return query.order("adjusted_at", { ascending: false });
}

async function getById(adjustmentId: string): Promise<ExpenseAdjustment> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("expense_adjustments")
    .select("*")
    .eq("id", adjustmentId)
    .single();
}

export const expenseAdjustmentsService = {
  list,
  getById,
};
