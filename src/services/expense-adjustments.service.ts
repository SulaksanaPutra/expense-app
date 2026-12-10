import { sessionService } from "@/services/session.service";
import { EXPENSE_ADJUSTMENT_TABLE, type ExpenseAdjustment } from "@/types";

async function list(
  groupId: string,
  filters: { expenseId?: string } = {},
): Promise<ExpenseAdjustment[]> {
  const supabase = await sessionService.getClient();
  let query = supabase
    .from(EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS)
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
    .from(EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS)
    .select("*")
    .eq("id", adjustmentId)
    .single();
}

export const expenseAdjustmentsService = {
  list,
  getById,
};
