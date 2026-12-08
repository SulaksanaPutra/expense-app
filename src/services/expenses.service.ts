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
  BadRequestError,
  ConflictError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  ServiceUnavailableError,
  UnauthorizedError,
  ValidationError,
} from "@/lib/errors";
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
  ExpenseRevisionInsert,
  GroupMember,
  Settlement,
  SplitBreakdownItem,
} from "@/types";
import { parseCycleParam } from "@/utils/cycles";

const REPORT_ROW_LIMIT = 10_000;

type RequestSupabaseClient = NonNullable<
  Awaited<ReturnType<typeof getRequestSupabaseClient>>
>;

interface AuthContext {
  supabase: RequestSupabaseClient;
  userId: string;
  memberships: GroupMember[];
}

async function resolveAuthContext(): Promise<AuthContext> {
  const [supabase, userId, memberships] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
  ]);

  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_NOT_CONFIGURED",
    );
  }

  if (!userId) {
    throw new UnauthorizedError("Authentication required.");
  }

  return { supabase, userId, memberships };
}

function toJsonSnapshot(expense: Expense): ExpenseRevisionInsert["old_snapshot"] {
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

async function assertExpenseUnlocked(params: {
  supabase: RequestSupabaseClient;
  expense: Expense;
  userId: string;
}): Promise<void> {
  const { supabase, expense, userId } = params;
  if (expense.is_locked) {
    throw new ConflictError(
      "This expense is locked and cannot be modified.",
      "EXPENSE_LOCKED",
    );
  }

  const [
    { data: cycleRows, error: cycleErr },
    { data: settlementRows, error: settleErr },
  ] = await Promise.all([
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
    throw new InternalServerError(
      cycleErr?.message ||
        settleErr?.message ||
        "Unable to verify expense lock state.",
      "SERVER_ERROR",
    );
  }

  const evaluation = evaluateExpenseLockAndSettlement({
    expense,
    currentUserId: userId,
    billingCycles: (cycleRows ?? []) as Array<
      Pick<BillingCycle, "group_id" | "period_start" | "period_end" | "status">
    >,
    settlements: (settlementRows ?? []) as Array<
      Pick<
        Settlement,
        "group_id" | "payer_id" | "recipient_id" | "status" | "settled_at"
      >
    >,
  });

  if (evaluation.isLocked) {
    throw new ConflictError(
      "This expense is locked and cannot be modified.",
      "EXPENSE_LOCKED",
    );
  }
}

export async function listExpenses(
  request: ListExpensesRequest = {},
): Promise<ListExpensesOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const requestedGroupId = request.groupId?.trim();

  if (requestedGroupId && requestedGroupId !== "all") {
    const isMember = memberships.some((m) => m.group_id === requestedGroupId);
    if (!isMember) {
      throw new ForbiddenError(
        "You do not have access to this group's expenses.",
      );
    }
  }

  const groupIds =
    requestedGroupId && requestedGroupId !== "all"
      ? [requestedGroupId]
      : memberships.map((m) => m.group_id);

  if (groupIds.length === 0) {
    return { expenses: [], totalCount: 0 };
  }

  const { data: rows, error } = await supabase
    .from("expenses")
    .select("*")
    .in("group_id", groupIds)
    .is("deleted_at", null)
    .order("expense_date", { ascending: false });

  if (error) {
    throw new InternalServerError(
      error.message || "Unable to load expenses.",
      "SERVER_ERROR",
    );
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
    expenses: filtered,
    totalCount: filtered.length,
  };
}

export async function getExpensesReport(
  request: ExpensesReportRequest = {},
): Promise<ExpensesReportOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const requestedGroupId = request.groupId?.trim();
  const cycleSlug = parseCycleParam(request.cycleSlug);

  if (requestedGroupId && requestedGroupId !== "all") {
    const isMember = memberships.some((m) => m.group_id === requestedGroupId);
    if (!isMember) {
      throw new ForbiddenError(
        "You do not have access to this group's expense report.",
      );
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
      scopeLabel,
      cycleSlug,
      expenses: [],
      totalCount: 0,
      truncated: false,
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
    throw new InternalServerError(
      error.message || "Unable to generate expenses report.",
      "SERVER_ERROR",
    );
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
    scopeLabel,
    cycleSlug,
    expenses: filtered.slice(0, REPORT_ROW_LIMIT),
    totalCount,
    truncated,
  };
}

export async function createExpense(
  request: CreateExpenseRequest,
): Promise<CreateExpenseOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    throw new ForbiddenError(
      "Only active group members can create expenses.",
    );
  }

  const description = request.description?.trim() ?? "";
  const category = request.category?.trim() ?? "";
  if (!description || !category) {
    throw new ValidationError("Description and category are required.");
  }

  const [{ data: group, error: groupErr }, { data: memberRows, error: memberErr }] =
    await Promise.all([
      supabase
        .from("groups")
        .select(
          "id, status, base_currency, allow_any_member_add_expense, require_receipt_over_100",
        )
        .eq("id", request.groupId)
        .maybeSingle(),
      supabase
        .from("group_members")
        .select("user_id, status")
        .eq("group_id", request.groupId)
        .eq("status", "ACTIVE"),
    ]);

  if (groupErr || memberErr) {
    throw new InternalServerError(
      groupErr?.message ||
        memberErr?.message ||
        "Unable to verify group configuration.",
      "SERVER_ERROR",
    );
  }

  if (!group) {
    throw new NotFoundError("Split group not found.");
  }

  if (group.status === "ARCHIVED") {
    throw new ConflictError(
      "Archived groups are read-only.",
      "GROUP_ARCHIVED",
    );
  }

  if (!group.allow_any_member_add_expense && membership.role !== "ADMIN") {
    throw new ForbiddenError(
      "Only group admins can add expenses in this group.",
    );
  }

  if (
    group.require_receipt_over_100 &&
    request.amountCents > 10_000 &&
    !request.receiptUrl
  ) {
    throw new BadRequestError(
      "A receipt is required for expenses over $100.",
      "RECEIPT_REQUIRED",
    );
  }

  const adjustmentTargetId = request.adjustmentForExpenseId?.trim() || null;
  if (adjustmentTargetId) {
    const { data: targetExpense, error: targetErr } = await supabase
      .from("expenses")
      .select("id, is_locked")
      .eq("id", adjustmentTargetId)
      .eq("group_id", request.groupId)
      .is("deleted_at", null)
      .maybeSingle();

    if (targetErr) {
      throw new InternalServerError(
        targetErr.message || "Unable to verify target expense for adjustment.",
        "SERVER_ERROR",
      );
    }

    if (!targetExpense) {
      throw new NotFoundError("Target expense for adjustment not found.");
    }

    if (!targetExpense.is_locked) {
      throw new BadRequestError(
        "Offsetting adjustments can only be created for locked expenses.",
        "EXPENSE_NOT_LOCKED",
      );
    }
  }

  const activeMemberIds = (memberRows ?? []).map((m) => m.user_id);
  const paidBy = request.paidBy?.trim() || userId;
  if (!activeMemberIds.includes(paidBy)) {
    throw new BadRequestError(
      "Payer must be an active member of the group.",
      "INVALID_PAYER",
    );
  }

  const allowNegative = Boolean(adjustmentTargetId);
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
    throw new BadRequestError(validation.message, validation.code);
  }

  const expenseDate =
    request.expenseDate?.trim() || new Date().toISOString().slice(0, 10);

  const { data: closedCycles, error: cycleErr } = await supabase
    .from("billing_cycles")
    .select("period_start, period_end, status")
    .eq("group_id", request.groupId)
    .eq("status", "CLOSED");

  if (cycleErr) {
    throw new InternalServerError(
      cycleErr.message || "Unable to verify billing cycle state.",
      "SERVER_ERROR",
    );
  }

  const expDay = expenseDate.slice(0, 10);
  const inClosedCycle = (closedCycles ?? []).some(
    (bc) =>
      expDay >= bc.period_start.slice(0, 10) &&
      expDay <= bc.period_end.slice(0, 10),
  );
  if (inClosedCycle && !allowNegative) {
    throw new ConflictError(
      "This billing cycle is closed. Create an adjustment expense instead.",
      "CYCLE_CLOSED",
    );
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
    adjustment_for_expense_id: adjustmentTargetId,
  };

  const { data: created, error: insertErr } = await supabase
    .from("expenses")
    .insert(insertPayload)
    .select("*")
    .single();

  if (insertErr || !created) {
    throw new InternalServerError(
      insertErr?.message || "Unable to create expense.",
      "SERVER_ERROR",
    );
  }

  return { expense: created };
}

export async function updateExpense(
  request: UpdateExpenseRequest,
): Promise<UpdateExpenseOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    throw new ForbiddenError(
      "Only active group members can update expenses.",
    );
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("expenses")
    .select("*")
    .eq("id", request.expenseId)
    .eq("group_id", request.groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchErr) {
    throw new InternalServerError(
      fetchErr.message || "Unable to load expense.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError("Expense not found.");
  }

  await assertExpenseUnlocked({ supabase, expense: existing, userId });

  const isAuthorized =
    existing.created_by === userId || membership.role === "ADMIN";
  if (!isAuthorized) {
    throw new ForbiddenError(
      "Only the expense creator or an active group admin can edit it.",
    );
  }

  const { data: memberRows, error: memberErr } = await supabase
    .from("group_members")
    .select("user_id")
    .eq("group_id", request.groupId)
    .eq("status", "ACTIVE");

  if (memberErr) {
    throw new InternalServerError(
      memberErr.message || "Unable to verify active group members.",
      "SERVER_ERROR",
    );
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
    throw new BadRequestError(validation.message, validation.code);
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
    throw new InternalServerError(
      updateErr?.message || "Unable to update expense.",
      "SERVER_ERROR",
    );
  }

  await supabase.from("expense_revisions").insert({
    expense_id: existing.id,
    updated_by: userId,
    old_snapshot: toJsonSnapshot(existing),
    new_snapshot: toJsonSnapshot(updated),
  });

  return { expense: updated };
}

export async function deleteExpense(
  request: DeleteExpenseRequest,
): Promise<DeleteExpenseOutput> {
  const { supabase, userId, memberships } = await resolveAuthContext();
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (!membership || membership.status !== "ACTIVE") {
    throw new ForbiddenError(
      "Only active group members can delete expenses.",
    );
  }

  const { data: existing, error: fetchErr } = await supabase
    .from("expenses")
    .select("*")
    .eq("id", request.expenseId)
    .eq("group_id", request.groupId)
    .is("deleted_at", null)
    .maybeSingle();

  if (fetchErr) {
    throw new InternalServerError(
      fetchErr.message || "Unable to load expense.",
      "SERVER_ERROR",
    );
  }

  if (!existing) {
    throw new NotFoundError("Expense not found.");
  }

  await assertExpenseUnlocked({ supabase, expense: existing, userId });

  const isAuthorized =
    existing.created_by === userId || membership.role === "ADMIN";
  if (!isAuthorized) {
    throw new ForbiddenError(
      "Only the expense creator or an active group admin can delete it.",
    );
  }

  const deletedAt = new Date().toISOString();
  const { error: deleteErr } = await supabase
    .from("expenses")
    .update({ deleted_at: deletedAt, updated_at: deletedAt })
    .eq("id", existing.id)
    .eq("group_id", request.groupId)
    .is("deleted_at", null);

  if (deleteErr) {
    throw new InternalServerError(
      deleteErr.message || "Unable to delete expense.",
      "SERVER_ERROR",
    );
  }

  return {
    expenseId: existing.id,
    deletedAt,
  };
}
