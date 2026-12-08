import { z } from "zod";
import {
  ExpenseRevisionResource,
  type ExpenseRevisionSnapshotResource,
  type ListExpenseRevisionsResponse,
} from "@/dto/expense-revisions";
import {
  ExpenseResource,
  type CreateExpenseResponse,
  type DeleteExpenseResponse,
  type ExpenseSplitItemRequest,
  type ListExpensesOutput,
  type ListExpensesResponse,
  type UpdateExpenseResponse,
} from "@/dto/expenses";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import { expenseRevisionsService } from "@/services/expense-revisions.service";
import { expensesService } from "@/services/expenses.service";
import { listGroupMembers } from "@/services/group-members.service";
import { listGroups } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  MEMBER_STATUS,
  SPLIT_METHOD,
  type ExpenseRevision,
  type Group,
  type Json,
  type SplitBreakdownItem,
  type User,
} from "@/types";

function buildFallbackUserResource(userId: string): UserResource {
  return { id: userId, fullName: "Unknown User", email: "", avatarUrl: null };
}

async function hydrateUsersMap(userIds: string[]): Promise<Map<string, UserResource>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) return new Map<string, UserResource>();

  let users: User[];
  try {
    users = await usersService.listByIds(uniqueIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) users = [];
    else throw err;
  }
  return new Map<string, UserResource>(users.map((user) => [user.id, UserResource.from(user)]));
}

function toBreakdownItems(items: ExpenseSplitItemRequest[]): SplitBreakdownItem[] {
  return items.map((item) => ({
    user_id: item.userId,
    share_cents: Math.trunc(item.shareCents),
    ...(item.percentage !== undefined ? { percentage: item.percentage } : {}),
    ...(item.shares !== undefined ? { shares: item.shares } : {}),
  }));
}

function resolveSnapshot(raw: Json): ExpenseRevisionSnapshotResource {
  const obj = (raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  return {
    description: String(obj.description ?? ""),
    category: String(obj.category ?? ""),
    amountCents: Number(obj.amountCents ?? obj.amount_cents ?? 0),
    currency: String(obj.currency ?? ""),
    expenseDate: String(obj.expenseDate ?? obj.expense_date ?? ""),
    splitMethod: String(
      obj.splitMethod ?? obj.split_method ?? SPLIT_METHOD.EQUAL,
    ) as ExpenseRevisionSnapshotResource["splitMethod"],
    paidBy: String(obj.paidBy ?? obj.paid_by ?? ""),
  };
}

async function list(rawInput: unknown = {}): Promise<ListExpensesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().optional(),
      cycleSlug: z.string().optional(),
      category: z.string().optional(),
      ownership: z.enum(["all", "paid-by-me", "split-with-me"]).optional(),
      status: z.enum(["all", "settled", "pending"]).optional(),
      searchQuery: z.string().optional(),
      sortBy: z.enum(["date-desc", "date-asc", "amount-desc", "amount-asc", "share-desc"]).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  let output: ListExpensesOutput;
  try {
    output = await expensesService.list(request);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          pagination: buildPaginationMeta(0, request.page, request.pageSize),
          totalCount: 0,
          ...(request.groupId ? { groupId: request.groupId } : {}),
          ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
        },
      };
    }
    throw err;
  }

  const [userById, groupsRes] = await Promise.all([
    hydrateUsersMap(output.expenses.map((expense) => expense.paid_by)),
    listGroups({ includeArchived: true }),
  ]);
  const groupById = new Map<string, Group>(groupsRes.groups.map((group) => [group.id, group]));

  const data = ExpenseResource.fromMany(
    output.expenses.map((expense) => {
      const group = groupById.get(expense.group_id);
      return {
        ...expense,
        groupName: group?.name ?? "Group",
        groupBaseCurrency: group?.base_currency ?? expense.currency,
        payer: userById.get(expense.paid_by) ?? buildFallbackUserResource(expense.paid_by),
      };
    }),
  );

  return {
    data,
    meta: {
      pagination: buildPaginationMeta(output.totalCount, request.page, request.pageSize),
      totalCount: output.totalCount,
      ...(request.groupId ? { groupId: request.groupId } : {}),
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
    },
  };
}

async function create(rawInput: unknown): Promise<CreateExpenseResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      paidBy: z.uuid().optional(),
      description: z.string().min(1),
      category: z.string().min(1),
      amountCents: z.number().int().positive(),
      expenseDate: z.string().optional(),
      splitMethod: z
        .enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])
        .optional(),
      splitBreakdown: z
        .array(
          z.object({ userId: z.uuid(), shareCents: z.number().int(), percentage: z.number().optional(), shares: z.number().optional() }),
        )
        .optional(),
      receiptUrl: z.string().nullable().optional(),
    }),
    rawInput,
  );

  const [userId, membersRes, groupsRes] = await Promise.all([
    sessionService.getUserId(),
    listGroupMembers(request.groupId),
    listGroups({ includeArchived: true }),
  ]);
  const group = groupsRes.groups.find((g) => g.id === request.groupId);
  if (!group) throw new RecordNotFoundError({ code: "GROUP_NOT_FOUND" });

  const activeMemberIds = membersRes.members
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.user_id);
  const paidBy = request.paidBy ?? userId;
  const splitMethod = request.splitMethod ?? SPLIT_METHOD.EQUAL;
  const rawBreakdown =
    request.splitBreakdown && request.splitBreakdown.length > 0
      ? toBreakdownItems(request.splitBreakdown)
      : expensesService.computeEqualSplit({ amountCents: request.amountCents, paidBy, participantIds: activeMemberIds });
  const breakdown = expensesService.resolveSplitBreakdown({
    amountCents: request.amountCents,
    splitMethod,
    splitBreakdown: rawBreakdown,
    activeMemberIds,
    paidBy,
  });

  const expense = await transactionsService.createExpenseAtomic({
    p_group_id: request.groupId,
    p_actor_id: userId,
    p_paid_by: paidBy,
    p_description: request.description.trim(),
    p_category: request.category.trim(),
    p_expense_date: request.expenseDate?.trim() || new Date().toISOString().slice(0, 10),
    p_amount_cents: Math.trunc(request.amountCents),
    p_currency: group.base_currency,
    p_split_method: splitMethod,
    p_split_breakdown: breakdown as unknown as Json,
    p_receipt_url: request.receiptUrl ?? null,
  });

  const userById = await hydrateUsersMap([expense.paid_by]);
  return {
    data: ExpenseResource.from({
      ...expense,
      groupName: group.name,
      groupBaseCurrency: group.base_currency,
      payer: userById.get(expense.paid_by) ?? buildFallbackUserResource(expense.paid_by),
    }),
  };
}

async function update(rawInput: unknown): Promise<UpdateExpenseResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      expenseId: z.uuid(),
      paidBy: z.uuid().optional(),
      description: z.string().min(1).optional(),
      category: z.string().min(1).optional(),
      amountCents: z.number().int().positive().optional(),
      expenseDate: z.string().optional(),
      splitMethod: z
        .enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES])
        .optional(),
      splitBreakdown: z
        .array(
          z.object({ userId: z.uuid(), shareCents: z.number().int(), percentage: z.number().optional(), shares: z.number().optional() }),
        )
        .optional(),
      receiptUrl: z.string().nullable().optional(),
    }),
    rawInput,
  );

  const [userId, existing, membersRes, groupsRes] = await Promise.all([
    sessionService.getUserId(),
    expensesService.getById(request.expenseId, request.groupId),
    listGroupMembers(request.groupId),
    listGroups({ includeArchived: true }),
  ]);

  const activeMemberIds = membersRes.members
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.user_id);
  const nextPaidBy = request.paidBy ?? existing.paid_by;
  const nextAmountCents = request.amountCents ?? existing.amount_cents;
  const nextSplitMethod = request.splitMethod ?? existing.split_method;
  const needsSplitResolution =
    request.splitBreakdown !== undefined ||
    request.amountCents !== undefined ||
    request.splitMethod !== undefined ||
    request.paidBy !== undefined;

  const resolvedBreakdown = needsSplitResolution
    ? expensesService.resolveSplitBreakdown({
        amountCents: nextAmountCents,
        splitMethod: nextSplitMethod,
        splitBreakdown:
          request.splitBreakdown && request.splitBreakdown.length > 0
            ? toBreakdownItems(request.splitBreakdown)
            : nextSplitMethod === SPLIT_METHOD.EQUAL
              ? expensesService.computeEqualSplit({ amountCents: nextAmountCents, paidBy: nextPaidBy, participantIds: activeMemberIds })
              : existing.split_breakdown,
        activeMemberIds,
        paidBy: nextPaidBy,
      })
    : null;

  const updated = await transactionsService.updateExpenseAtomic({
    p_group_id: request.groupId,
    p_expense_id: request.expenseId,
    p_actor_id: userId,
    p_paid_by: request.paidBy ?? null,
    p_description: request.description?.trim() ?? null,
    p_category: request.category?.trim() ?? null,
    p_expense_date: request.expenseDate?.trim() ?? null,
    p_amount_cents: request.amountCents !== undefined ? Math.trunc(request.amountCents) : null,
    p_currency: null,
    p_split_method: request.splitMethod ?? null,
    p_split_breakdown: resolvedBreakdown ? (resolvedBreakdown as unknown as Json) : null,
    p_receipt_url: request.receiptUrl !== undefined ? request.receiptUrl : null,
    p_clear_receipt_url: request.receiptUrl === null,
  });

  const group = groupsRes.groups.find((g) => g.id === request.groupId);
  const userById = await hydrateUsersMap([updated.paid_by]);
  return {
    data: ExpenseResource.from({
      ...updated,
      groupName: group?.name ?? "Group",
      groupBaseCurrency: group?.base_currency ?? updated.currency,
      payer: userById.get(updated.paid_by) ?? buildFallbackUserResource(updated.paid_by),
    }),
  };
}

async function deleteExpense(rawInput: unknown): Promise<DeleteExpenseResponse> {
  const request = parseInput(z.object({ groupId: z.uuid(), expenseId: z.uuid() }), rawInput);
  const userId = await sessionService.getUserId();
  const deleted = await transactionsService.deleteExpenseAtomic({
    p_group_id: request.groupId,
    p_expense_id: request.expenseId,
    p_actor_id: userId,
  });
  return {
    data: {
      expenseId: deleted.id,
      deletedAt: deleted.deleted_at ?? new Date().toISOString(),
    },
  };
}

async function listRevisions(rawInput: unknown): Promise<ListExpenseRevisionsResponse> {
  const request = parseInput(z.object({ expenseId: z.uuid() }), rawInput);
  let revisions: ExpenseRevision[];
  try {
    revisions = await expenseRevisionsService.listByExpense(request.expenseId);
  } catch (err) {
    if (err instanceof RecordNotFoundError) return { data: [], meta: { totalCount: 0 } };
    throw err;
  }

  const userById = await hydrateUsersMap(revisions.map((r) => r.updated_by));
  const data = ExpenseRevisionResource.fromMany(
    revisions.map((revision) => ({
      ...revision,
      updatedByUser: userById.get(revision.updated_by) ?? buildFallbackUserResource(revision.updated_by),
      old_snapshot: resolveSnapshot(revision.old_snapshot),
      new_snapshot: resolveSnapshot(revision.new_snapshot),
    })),
  );
  return { data, meta: { totalCount: data.length } };
}

export const expensesController = {
  list,
  create,
  update,
  delete: deleteExpense,
  listRevisions,
};
