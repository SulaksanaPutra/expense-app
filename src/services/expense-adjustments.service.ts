import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import { resolveLedgerSplit } from "@/lib/security/ledger-guards";
import { EXPENSE_ADJUSTMENT_TABLE, type ExpenseAdjustment } from "@/types";

async function list(
  groupId: string,
  filters: { expenseId?: string } = {},
): Promise<ExpenseAdjustment[]> {
  const supabase = await authSession.getClient();
  let query = supabase
    .from(EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS)
    .select("*")
    .eq("group_id", groupId);

  if (filters.expenseId) {
    query = query.eq("expense_id", filters.expenseId);
  }

  const rows = await loadOptionalRecord(() =>
    query.order("adjusted_at", { ascending: false }),
  );
  return rows ?? [];
}

async function getById(adjustmentId: string): Promise<ExpenseAdjustment> {
  const supabase = await authSession.getClient();
  return supabase
    .from(EXPENSE_ADJUSTMENT_TABLE.EXPENSE_ADJUSTMENTS)
    .select("*")
    .eq("id", adjustmentId)
    .single();
}

export const expenseAdjustmentsService = {
  list,
  getById,
  resolveLedgerSplit,
};
