import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import { EXPENSE_REVISION_TABLE, type ExpenseRevision } from "@/types";

async function listByExpense(expenseId: string): Promise<ExpenseRevision[]> {
  const supabase = await authSession.getClient();
  const rows = await loadOptionalRecord(() =>
    supabase
      .from(EXPENSE_REVISION_TABLE.EXPENSE_REVISIONS)
      .select("*")
      .eq("expense_id", expenseId)
      .order("created_at", { ascending: false }),
  );
  return rows ?? [];
}

async function getLatestByExpense(expenseId: string): Promise<ExpenseRevision> {
  const supabase = await authSession.getClient();
  return supabase
    .from(EXPENSE_REVISION_TABLE.EXPENSE_REVISIONS)
    .select("*")
    .eq("expense_id", expenseId)
    .eq("is_latest", true)
    .single();
}

export const expenseRevisionsService = {
  listByExpense,
  getLatestByExpense,
};
