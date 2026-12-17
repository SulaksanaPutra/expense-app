import { queryExpenseById } from "@/services/readers/expenses";
import { sessionService } from "@/services/session.service";
import {
  EXPENSE_REVISION_TABLE,
  type Expense,
  type ExpenseRevision,
} from "@/types";

async function listByExpense(expenseId: string): Promise<ExpenseRevision[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(EXPENSE_REVISION_TABLE.EXPENSE_REVISIONS)
    .select("*")
    .eq("expense_id", expenseId)
    .order("created_at", { ascending: false });
}

async function getLatestByExpense(
  expenseId: string,
): Promise<ExpenseRevision> {
  const supabase = await sessionService.getClient();
  return supabase
    .from(EXPENSE_REVISION_TABLE.EXPENSE_REVISIONS)
    .select("*")
    .eq("expense_id", expenseId)
    .eq("is_latest", true)
    .single();
}

async function getExpenseById(expenseId: string): Promise<Expense> {
  const supabase = await sessionService.getClient();
  return queryExpenseById(supabase, expenseId);
}

export const expenseRevisionsService = {
  listByExpense,
  getLatestByExpense,
  getExpenseById,
};
