import { sessionService } from "@/services/session.service";
import type { ExpenseRevision } from "@/types";

async function listByExpense(expenseId: string): Promise<ExpenseRevision[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("expense_revisions")
    .select("*")
    .eq("expense_id", expenseId)
    .order("created_at", { ascending: false });
}

async function getLatestByExpense(
  expenseId: string,
): Promise<ExpenseRevision> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("expense_revisions")
    .select("*")
    .eq("expense_id", expenseId)
    .eq("is_latest", true)
    .single();
}

export const expenseRevisionsService = {
  listByExpense,
  getLatestByExpense,
};
