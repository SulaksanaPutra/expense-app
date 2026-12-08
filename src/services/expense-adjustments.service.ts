import { sessionService } from "@/services/session.service";
import type { ExpenseAdjustment } from "@/types";

async function listByGroup(groupId: string): Promise<ExpenseAdjustment[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("expense_adjustments")
    .select("*")
    .eq("group_id", groupId)
    .order("adjusted_at", { ascending: false });
}

async function listByExpense(
  groupId: string,
  expenseId: string,
): Promise<ExpenseAdjustment[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("expense_adjustments")
    .select("*")
    .eq("group_id", groupId)
    .eq("expense_id", expenseId)
    .order("adjusted_at", { ascending: false });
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
  listByGroup,
  listByExpense,
  getById,
};
