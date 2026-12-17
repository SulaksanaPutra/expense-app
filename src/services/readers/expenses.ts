import type { createWrappedClient } from "@/lib/supabase/server";
import { EXPENSE_TABLE, type Expense } from "@/types";

export async function queryExpenseById(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  expenseId: string,
  groupId?: string,
): Promise<Expense> {
  const query = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*")
    .eq("id", expenseId)
    .is("deleted_at", null);
  return (groupId !== undefined ? query.eq("group_id", groupId) : query).single();
}

export async function queryExpenses(
  supabase: Awaited<ReturnType<typeof createWrappedClient>>,
  options: {
    groupId?: string;
    search?: string;
    orderByCreatedAtDesc?: boolean;
    limit?: number;
    rangeEnd?: number;
  } = {},
): Promise<Expense[]> {
  let q = supabase.from(EXPENSE_TABLE.EXPENSES).select("*").is("deleted_at", null);
  if (options.groupId !== undefined) { q = q.eq("group_id", options.groupId); }
  if (options.search) { q = q.ilike("description", `%${options.search}%`); }
  q = q.order("expense_date", { ascending: false });
  if (options.orderByCreatedAtDesc) { q = q.order("created_at", { ascending: false }); }
  if (options.rangeEnd !== undefined) { return q.range(0, options.rangeEnd); }
  return options.limit !== undefined ? q.limit(options.limit) : q;
}
