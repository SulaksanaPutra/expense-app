import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
import type {
  CreateExpenseOutput,
  CreateExpenseRequest,
  DeleteExpenseOutput,
  DeleteExpenseRequest,
  ExpensesReportOutput,
  ExpensesReportRequest,
  ListExpensesOutput,
  ListExpensesRequest,
  UpdateExpenseOutput,
  UpdateExpenseRequest,
} from "@/dto/expenses";
import {
  evaluateExpenseLockAndSettlement,
  filterAndSortExpenses,
} from "@/services/engines/expense-ledger";
import {
  computeEqualSplit,
  validateSplitBreakdown,
} from "@/services/engines/split-engine";
import {
  getAuthenticatedMemberships,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type {
  BillingCycle,
  Expense,
  ExpenseInsert,
  GroupMember,
  Settlement,
  SplitBreakdownItem,
} from "@/types";
import type { Database, Json } from "@/types/database";
import { parseCycleParam } from "@/utils/cycles";

const REPORT_ROW_LIMIT = 10_000;

interface AuthContext {
  supabase: SupabaseClient<Database>;
  userId: string;
  memberships: GroupMember[];
}

async function resolveAuthContext(): Promise<
  { ok: true; ctx: AuthContext } | { ok: false; failure: ActionResult<never> }
> {
  const [supabase, userId, memberships] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);

  if (!supabase) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 503,
        code: "SUPABASE_NOT_CONFIGURED",
        error: "Supabase environment is not configured.",
      },
    };
  }

  if (!userId) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Authentication required.",
      },
    };
  }

  return { ok: true, ctx: { supabase, userId, memberships } };
}

function toJsonSnapshot(expense: Expense): Json {
  return {
    id: expense.id,
    group_id: expense.group_id,
    created_by: expense.created_by,
    paid_by: expense.paid_by,
    description: expense.description,
    category: expense.category,
    expense_date: expense.expense_date,
    amount_cents: expense.amount_cents,
    currency: expense.currency,
    split_method: expense.split_method,
    split_breakdown: expense.split_breakdown.map((item) => ({
      user_id: item.user_id,
      share_cents: item.share_cents,
      ...(item.percentage !== undefined ? { percentage: item.percentage } : {}),
      ...(item.shares !== undefined ? { shares: item.shares } : {}),
    })),
    receipt_url: expense.receipt_url,
    adjustment_for_expense_id: expense.adjustment_for_expense_id,
    is_locked: expense.is_locked,
  };
}

function mapSplitBreakdownRequests(
  items: NonNullable<CreateExpenseRequest["splitBreakdown"]>,
): SplitBreakdownItem[] {
  return items.map((item) => ({
    user_id: item.userId,
    share_cents: Math.trunc(item.shareCents),
    ...(item.percentage !== undefined ? { percentage: item.percentage } : {}),
    ...(item.shares !== undefined ? { shares: item.shares } : {}),
  }));
}

async function checkExpenseLockStatus(params: {
  supabase: SupabaseClient<Database>;
  expense: Expense;
  userId: string;
}): Promise<{ locked: boolean; errorMessage?: string }> {
  const { supabase, expense, userId } = params;
  if (expense.is_locked) {
    return { locked: true };
  }

  const [{ data: cycleRows, error: cycleErr }, { data: settlementRows, error: settleErr }] =
    await Promise.all([
      supabase
        .from("billing_cycles")
        .select("group_id, period_start, period_end, status")
        .eq("group_id", expense.group_id)
        .eq("status", "CLOSED"),
      supabase
        .from("settlements")
        .select("group_id, payer_id, recipient_id, status, settled_at")
        .eq("group_id", expense.group_id),
    ]);

  if (cycleErr || settleErr) {
    return {
      locked: false,
      errorMessage:
        cycleErr?.message ||
        settleErr?.message ||
        "Unable to verify expense lock state.",
    };
  }

  const evaluation = evaluateExpenseLockAndSettlement({
    expense,
    currentUserId: userId,
    billingCycles: (cycleRows ?? []) as Array<
      Pick<BillingCycle, "group_id" | "period_start" | "period_end" | "status">
    >,
    settlements: (settlementRows ?? []) as Array<
      Pick<Settlement, "group_id" | "payer_id" | "recipient_id" | "status" | "settled_at">
    >,
  });

  return { locked: evaluation.isLocked };
}

export async function listExpenses(
  request: ListExpensesRequest = {},
): Promise<ActionResult<ListExpensesOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const requestedGroupId = request.groupId?.trim();

  if (requestedGroupId && requestedGroupId !== "all") {
    const isMember = memberships.some((m) => m.group_id === requestedGroupId);
    if (!isMember) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        error: "You do not have access to this group's expenses.",
      };
    }
  }

  const groupIds =
    requestedGroupId && requestedGroupId !== "all"
      ? [requestedGroupId]
      : memberships.map((m) => m.group_id);

  if (groupIds.length === 0) {
    return { ok: true, data: { expenses: [], totalCount: 0 } };
  }

  const { data: rows, error } = await supabase
    .from("expenses")
    .select("*")
    .in("group_id", groupIds)
    .is("deleted_at", null)
    .order("expense_date", { ascending: false });

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to load expenses.",
    };
  }

  const filtered = filterAndSortExpenses({
    expenses: rows ?? [],
    activeGroupId: requestedGroupId || "all",
    cycleSlug: request.cycleSlug,
    currentUserId: userId,
    ownership: request.ownership,
    status: request.status,
    searchQuery: request.searchQuery,
    category: request.category,
    sortBy: request.sortBy,
  });

  return {
    ok: true,
    data: {
      expenses: filtered,
      totalCount: filtered.length,
    },
  };
}

export async function getExpensesReport(
  request: ExpensesReportRequest = {},
): Promise<ActionResult<ExpensesReportOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const requestedGroupId = request.groupId?.trim();
  const cycleSlug = parseCycleParam(request.cycleSlug);

  if (requestedGroupId && requestedGroupId !== "all") {
    const isMember = memberships.some((m) => m.group_id === requestedGroupId);
    if (!isMember) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        error: "You do not have access to this group's expense report.",
      };
    }
  }

  const groupIds =
    requestedGroupId && requestedGroupId !== "all"
      ? [requestedGroupId]
      : memberships.map((m) => m.group_id);

  const scopeLabel =
    requestedGroupId && requestedGroupId !== "all"
      ? `group:${requestedGroupId}`
      : "all-groups";

  if (groupIds.length === 0) {
    return {
      ok: true,
      data: {
        scopeLabel,
        cycleSlug,
        expenses: [],
        totalCount: 0,
        truncated: false,
      },
    };
  }

  const { data: rows, error } = await supabase
    .from("expenses")
    .select("*")
    .in("group_id", groupIds)
    .is("deleted_at", null)
    .order("expense_date", { ascending: false })
    .limit(REPORT_ROW_LIMIT + 1);

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to generate expenses report.",
    };
  }

  const filtered = filterAndSortExpenses({
    expenses: rows ?? [],
    activeGroupId: requestedGroupId || "all",
    cycleSlug,
    currentUserId: userId,
    ownership: request.ownership,
    status: request.status,
    searchQuery: request.searchQuery,
    category: request.category,
    sortBy: request.sortBy,
  });

  const totalCount = filtered.length;
  const truncated = totalCount > REPORT_ROW_LIMIT;

  return {
    ok: true,
    data: {
      scopeLabel,
      cycleSlug,
      expenses: filtered.slice(0, REPORT_ROW_LIMIT),
      totalCount,
      truncated,
    },
  };
}

export async function createExpense(
  request: CreateExpenseRequest,
): Promise<ActionResult<CreateExpenseOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group members can create expenses.",
    };
  }

  const description = request.description?.trim() ?? "";
  const category = request.category?.trim() ?? "";
  if (!description || !category) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Description and category are required.",
    };
  }

  const [{ data: group, error: groupErr }, { data: memberRows, error: memberErr }] =
    await Promise.all([
      supabase
        .from("groups")
        .select("id, status, base_currency, allow_any_member_add_expense")
        .eq("id", request.groupId)
        .maybeSingle(),
      supabase
        .from("group_members")
        .select("user_id, status")
        .eq("group_id", request.groupId)
        .eq("status", "ACTIVE"),
    ]);

  if (groupErr || memberErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error:
        groupErr?.message ||
        memberErr?.message ||
        "Unable to verify group configuration.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only.",
    };
  }

  if (!group.allow_any_member_add_expense && membership.role !== "ADMIN") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only group admins can add expenses in this group.",
    };
  }

  const activeMemberIds = (memberRows ?? []).map((m) => m.user_id);
  const paidBy = request.paidBy?.trim() || userId;
  if (!activeMemberIds.includes(paidBy)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_PAYER",
      error: "Payer must be an active member of the group.",
    };
  }

  const allowNegative = Boolean(request.adjustmentForExpenseId);
  const splitMethod = request.splitMethod ?? "EQUAL";
  const rawBreakdown =
    request.splitBreakdown && request.splitBreakdown.length > 0
      ? mapSplitBreakdownRequests(request.splitBreakdown)
      : computeEqualSplit({
          amountCents: request.amountCents,
          paidBy,
          participantIds: activeMemberIds,
        });

  const validation = validateSplitBreakdown({
    amountCents: request.amountCents,
    splitMethod,
    splitBreakdown: rawBreakdown,
    activeMemberIds,
    allowNegative,
    paidBy,
  });

  if (!validation.ok) {
    return {
      ok: false,
      status: 400,
      code: validation.code,
      error: validation.message,
    };
  }

  const expenseDate =
    request.expenseDate?.trim() || new Date().toISOString().slice(0, 10);

  const { data: closedCycles, error: cycleErr } = await supabase
    .from("billing_cycles")
    .select("period_start, period_end, status")
    .eq("group_id", request.groupId)
    .eq("status", "CLOSED");

  if (cycleErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: cycleErr.message || "Unable to verify billing cycle state.",
    };
  }

  const expDay = expenseDate.slice(0, 10);
  const inClosedCycle = (closedCycles ?? []).some(
    (bc) =>
      expDay >= bc.period_start.slice(0, 10) &&
      expDay <= bc.period_end.slice(0, 10),
  );
  if (inClosedCycle && !allowNegative) {
    return {
      ok: false,
      status: 409,
      code: "CYCLE_CLOSED",
      error:
        "This billing cycle is closed. Create an adjustment expense instead.",
    };
  }

  const insertPayload: ExpenseInsert = {
    group_id: request.groupId,
    created_by: userId,
    paid_by: paidBy,
    description,
    category,
    expense_date: expenseDate,
    amount_cents: Math.trunc(request.amountCents),
    currency: group.base_currency,
    split_method: splitMethod,
    split_breakdown: validation.breakdown,
    receipt_url: request.receiptUrl ?? null,
    adjustment_for_expense_id: request.adjustmentForExpenseId ?? null,
  };

  const { data: created, error: insertErr } = await supabase
    .from("expenses")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertErr || !created) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: insertErr?.message || "Unable to create expense.",
    };
  }

  return { ok: true, data: { expense: created } };
}

export async function updateExpense(
  request: UpdateExpenseRequest,
): Promise<ActionResult<UpdateExpenseOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group members can update expenses.",
    };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("expenses")
    .select("*")
    .eq("id", request.expenseId)
    .eq("group_id", request.groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchErr.message || "Unable to load expense.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Expense not found.",
    };
  }

  const isAuthorized =
    existing.created_by === userId || membership.role === "ADMIN";
  if (!isAuthorized) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only the expense creator or an active group admin can edit it.",
    };
  }

  const lockState = await checkExpenseLockStatus({
    supabase,
    expense: existing,
    userId,
  });
  if (lockState.errorMessage) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: lockState.errorMessage,
    };
  }
  if (lockState.locked) {
    return {
      ok: false,
      status: 409,
      code: "EXPENSE_LOCKED",
      error:
        "This expense is locked by a closed cycle or confirmed settlement.",
    };
  }

  const { data: memberRows, error: memberErr } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", request.groupId)
    .eq("status", "ACTIVE");

  if (memberErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: memberErr.message || "Unable to verify active group members.",
    };
  }

  const activeMemberIds = (memberRows ?? []).map((m) => m.user_id);
  const nextPaidBy = request.paidBy ?? existing.paid_by;
  const nextAmountCents = request.amountCents ?? existing.amount_cents;
  const nextSplitMethod = request.splitMethod ?? existing.split_method;
  const nextBreakdownInput = request.splitBreakdown
    ? mapSplitBreakdownRequests(request.splitBreakdown)
    : existing.split_breakdown;

  const validation = validateSplitBreakdown({
    amountCents: nextAmountCents,
    splitMethod: nextSplitMethod,
    splitBreakdown: nextBreakdownInput,
    activeMemberIds,
    allowNegative: Boolean(existing.adjustment_for_expense_id),
    paidBy: nextPaidBy,
  });

  if (!validation.ok) {
    return {
      ok: false,
      status: 400,
      code: validation.code,
      error: validation.message,
    };
  }

  const nowIso = new Date().toISOString();
  const updatePayload = {
    paid_by: nextPaidBy,
    description: request.description?.trim() || existing.description,
    category: request.category?.trim() || existing.category,
    expense_date: request.expenseDate?.trim() || existing.expense_date,
    amount_cents: Math.trunc(nextAmountCents),
    split_method: nextSplitMethod,
    split_breakdown: validation.breakdown,
    receipt_url:
      request.receiptUrl !== undefined
        ? request.receiptUrl
        : existing.receipt_url,
    updated_at: nowIso,
  };

  const { data: updated, error: updateErr } = await supabase
    .from("expenses")
    .update(updatePayload)
    .eq("id", existing.id)
    .eq("group_id", request.groupId)
    .is("deleted_at", null)
    .select("*")
    .single();

  if (updateErr || !updated) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: updateErr?.message || "Unable to update expense.",
    };
  }

  await supabase.from("expense_revisions").insert({
    expense_id: existing.id,
    updated_by: userId,
    old_snapshot: toJsonSnapshot(existing),
    new_snapshot: toJsonSnapshot(updated),
  });

  return { ok: true, data: { expense: updated } };
}

export async function deleteExpense(
  request: DeleteExpenseRequest,
): Promise<ActionResult<DeleteExpenseOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group members can delete expenses.",
    };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("expenses")
    .select("*")
    .eq("id", request.expenseId)
    .eq("group_id", request.groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: fetchErr.message || "Unable to load expense.",
    };
  }

  if (!existing) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Expense not found.",
    };
  }

  const isAuthorized =
    existing.created_by === userId || membership.role === "ADMIN";
  if (!isAuthorized) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only the expense creator or an active group admin can delete it.",
    };
  }

  const lockState = await checkExpenseLockStatus({
    supabase,
    expense: existing,
    userId,
  });
  if (lockState.errorMessage) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: lockState.errorMessage,
    };
  }
  if (lockState.locked) {
    return {
      ok: false,
      status: 409,
      code: "EXPENSE_LOCKED",
      error:
        "This expense is locked by a closed cycle or confirmed settlement.",
    };
  }

  const deletedAt = new Date().toISOString();
  const { error: deleteErr } = await supabase
    .from("expenses")
    .update({ deleted_at: deletedAt, updated_at: deletedAt })
    .eq("id", existing.id)
    .eq("group_id", request.groupId)
    .is("deleted_at", null);

  if (deleteErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: deleteErr.message || "Unable to delete expense.",
    };
  }

  return {
    ok: true,
    data: {
      expenseId: existing.id,
      deletedAt,
    },
  };
}
