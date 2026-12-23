import type { ListExpensesOutput, ListExpensesRequest } from "@/dto/expenses";
import { getPaginationRange } from "@/lib/api/pagination";
import { authSession } from "@/lib/auth/session";
import { loadOptionalRecord } from "@/lib/errors/optional-record";
import {
  resolveLedgerSplit,
  toSplitBreakdownItems,
} from "@/lib/security/ledger-guards";
import {
  EXPENSE_OWNERSHIP_FILTER,
  EXPENSE_SORT_BY,
  EXPENSE_TABLE,
  type Expense,
} from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

async function list(
  request: ListExpensesRequest = {},
): Promise<ListExpensesOutput> {
  const requestedGroupId = request.groupId?.trim();
  const hasExplicitGroup = Boolean(
    requestedGroupId && requestedGroupId !== ALL_GROUPS_VALUE,
  );
  if (!hasExplicitGroup && request.groupIds?.length === 0) {
    return { expenses: [], totalCount: 0 };
  }

  const supabase = await authSession.getClient();
  const { from, to } = getPaginationRange(request);
  let query = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*", { count: "exact" })
    .is("deleted_at", null);

  if (hasExplicitGroup && requestedGroupId) {
    query = query.eq("group_id", requestedGroupId);
  } else if (request.groupIds !== undefined) {
    query = query.in("group_id", request.groupIds);
  }

  const requestedCategory = request.category?.trim();
  if (requestedCategory && requestedCategory !== ALL_GROUPS_VALUE) {
    query = query.eq("category", requestedCategory);
  }

  if (request.ownership === EXPENSE_OWNERSHIP_FILTER.PAID_BY_ME) {
    const userId = await authSession.getUserId();
    query = query.eq("paid_by", userId);
  }

  const searchQuery = request.searchQuery?.trim();
  if (searchQuery) {
    query = query.ilike("description", `%${searchQuery}%`);
  }

  if (request.sortBy === EXPENSE_SORT_BY.DATE_ASC) {
    query = query.order("expense_date", { ascending: true });
  } else if (request.sortBy === EXPENSE_SORT_BY.AMOUNT_DESC) {
    query = query.order("amount_cents", { ascending: false });
  } else if (request.sortBy === EXPENSE_SORT_BY.AMOUNT_ASC) {
    query = query.order("amount_cents", { ascending: true });
  } else {
    query = query.order("expense_date", { ascending: false });
  }

  const result = await loadOptionalRecord(() => query.range(from, to));
  const expenses = result?.data ?? [];
  return { expenses, totalCount: result?.count ?? expenses.length };
}

async function getById(expenseId: string, groupId?: string): Promise<Expense> {
  const supabase = await authSession.getClient();
  let query = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*")
    .eq("id", expenseId)
    .is("deleted_at", null);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

export const expensesService = {
  list,
  getById,
  resolveLedgerSplit,
  toSplitBreakdownItems,
};
