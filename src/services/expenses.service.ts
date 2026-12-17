import type { ListExpensesOutput, ListExpensesRequest } from "@/dto/expenses";
import { getPaginationRange } from "@/lib/api/pagination";
import { sessionService } from "@/services/session.service";
import {
  EXPENSE_OWNERSHIP_FILTER,
  EXPENSE_SORT_BY,
  EXPENSE_TABLE,
  type Expense,
  type Group,
} from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

async function list(
  request: ListExpensesRequest = {},
): Promise<ListExpensesOutput> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);
  let query = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*", { count: "exact" })
    .is("deleted_at", null);

  const requestedGroupId = request.groupId?.trim();
  if (requestedGroupId && requestedGroupId !== ALL_GROUPS_VALUE) {
    query = query.eq("group_id", requestedGroupId);
  }

  const requestedCategory = request.category?.trim();
  if (requestedCategory && requestedCategory !== ALL_GROUPS_VALUE) {
    query = query.eq("category", requestedCategory);
  }

  if (request.ownership === EXPENSE_OWNERSHIP_FILTER.PAID_BY_ME) {
    const userId = await sessionService.getUserId();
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

  const { data, count } = await query.range(from, to);
  return { expenses: data, totalCount: count ?? data.length };
}

async function getById(expenseId: string, groupId?: string): Promise<Expense> {
  const supabase = await sessionService.getClient();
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

async function listGroups(): Promise<Group[]> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("groups")
    .select("*")
    .order("created_at", { ascending: true });
}

async function getGroupById(groupId: string): Promise<Group> {
  const supabase = await sessionService.getClient();
  return supabase.from("groups").select("*").eq("id", groupId).single();
}

export const expensesService = { list, getById, listGroups, getGroupById };
