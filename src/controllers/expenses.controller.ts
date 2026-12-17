import { z } from "zod";
import {
  type CreateExpenseRequest,
  type CreateExpenseResponse,
  type DeleteExpenseResponse,
  ExpenseResource,
  type ExpenseSplitItemRequest,
  type ExpenseSplitItemResource,
  type ListExpensesResponse,
  type UpdateExpenseRequest,
  type UpdateExpenseResponse,
} from "@/dto/expenses";
import { UserResource } from "@/dto/users";
import { buildPaginationMeta } from "@/lib/api/pagination";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { RecordNotFoundError } from "@/lib/errors";
import {
  requireGroup,
  resolveLedgerSplit,
  toSplitBreakdownItems,
} from "@/lib/security/ledger-guards";
import {
  computeEqualSplit,
  resolveSplitBreakdown,
} from "@/lib/transform/expense-splits";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  EXPENSE_DEFAULTS,
  EXPENSE_OWNERSHIP_FILTER,
  EXPENSE_SORT_BY,
  EXPENSE_STATUS_FILTER,
  MEMBER_STATUS,
  SPLIT_METHOD,
} from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

const ISO_DATE_REGEX = /^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const ISO_DATETIME_REGEX =
  /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return (
    parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day
  );
}

function isValidIsoDateOrDateTime(value: string): boolean {
  if (isValidIsoDate(value)) return true;
  const dtMatch = ISO_DATETIME_REGEX.exec(value);
  if (!dtMatch) return false;
  return isValidIsoDate(dtMatch[1]) && Number.isFinite(Date.parse(value));
}

async function list(rawInput: unknown = {}): Promise<ListExpensesResponse> {
  const request = parseInput(z.object({
      groupId: z.string().optional(),
      cycleSlug: z.string().optional(),
      category: z.string().trim().max(80).optional(),
      ownership: z.enum([EXPENSE_OWNERSHIP_FILTER.ALL, EXPENSE_OWNERSHIP_FILTER.PAID_BY_ME, EXPENSE_OWNERSHIP_FILTER.SPLIT_WITH_ME]).optional(),
      status: z.enum([EXPENSE_STATUS_FILTER.ALL, EXPENSE_STATUS_FILTER.SETTLED, EXPENSE_STATUS_FILTER.PENDING]).optional(),
      searchQuery: z.string().trim().max(200).optional(),
      sortBy: z.enum([EXPENSE_SORT_BY.DATE_DESC, EXPENSE_SORT_BY.DATE_ASC, EXPENSE_SORT_BY.AMOUNT_DESC, EXPENSE_SORT_BY.AMOUNT_ASC, EXPENSE_SORT_BY.SHARE_DESC]).optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }), rawInput);

  const userId = await sessionService.getUserId();
  const requestedGroupId = request.groupId?.trim();
  let output: Awaited<ReturnType<typeof expensesService.list>>;
  if (requestedGroupId && requestedGroupId !== ALL_GROUPS_VALUE) {
    await assertActiveGroupMember(
      async () => userId,
      (uid) => groupMembersService.getByGroupAndUser(requestedGroupId, uid),
    );
    output = await expensesService.list({ ...request, groupId: requestedGroupId });
  } else {
    const memberships = await groupMembersService.listByUser(userId);
    const activeGroupIds = new Set(
      memberships.filter((m) => m.status === MEMBER_STATUS.ACTIVE).map((m) => m.group_id),
    );
    const rawOutput = await expensesService.list({
      cycleSlug: request.cycleSlug,
      category: request.category,
      ownership: request.ownership,
      status: request.status,
      searchQuery: request.searchQuery,
      sortBy: request.sortBy,
      page: request.page,
      pageSize: request.pageSize,
    });
    const scopedExpenses = rawOutput.expenses.filter((expense) => activeGroupIds.has(expense.group_id));
    output = { expenses: scopedExpenses, totalCount: scopedExpenses.length };
  }

  const [userById, groups] = await Promise.all([
    hydrateMapById(
      output.expenses.map((expense) => expense.paid_by),
      (ids) => usersService.listByIds(ids),
      (rows) => UserResource.fromMany(rows),
    ),
    expensesService.listGroups(),
  ]);
  const groupById = new Map(groups.map((group) => [group.id, group]));

  const data = ExpenseResource.fromMany(
    output.expenses.map((expense) => {
      const group = groupById.get(expense.group_id);
      return {
        ...expense,
        groupName: group?.name ?? EXPENSE_DEFAULTS.FALLBACK_GROUP_NAME,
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
  const request: CreateExpenseRequest = parseInput(
    z.object({
      groupId: z.uuid(),
      paidBy: z.uuid().optional(),
      description: z.string().trim().min(1).max(500),
      category: z.string().trim().min(1).max(80),
      amountCents: z.number().int().refine((v: number): boolean => Number.isSafeInteger(v) && v > 0),
      expenseDate: z.string().trim().refine(isValidIsoDateOrDateTime).optional(),
      splitMethod: z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES]).optional(),
      splitBreakdown: z.array(z.object({
        userId: z.uuid(),
        shareCents: z.number().int().refine((v: number): boolean => Number.isSafeInteger(v)),
        percentage: z.number().min(0).max(100).optional(),
        shares: z.number().min(0).optional(),
      })).optional(),
      receiptUrl: z.string().max(2048).nullable().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupMember(
    async () => userId,
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  const [membersRes, group] = await Promise.all([
    groupMembersService.listByGroup(request.groupId),
    requireGroup(() => expensesService.getGroupById(request.groupId)),
  ]);

  const { paidBy, splitMethod, breakdown } = resolveLedgerSplit(
    {
      members: membersRes.members,
      actorId: userId,
      paidBy: request.paidBy,
      amountCents: request.amountCents,
      splitMethod: request.splitMethod,
      splitBreakdown: request.splitBreakdown as ExpenseSplitItemRequest[] | undefined,
    },
    { computeEqualSplit, resolveSplitBreakdown },
  );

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
    p_split_breakdown: breakdown as unknown as Record<string, unknown> | unknown[] | string | number | boolean | null,
    p_receipt_url: request.receiptUrl ?? null,
  });

  const userById = await hydrateMapById(
    [expense.paid_by],
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );
  const data: CreateExpenseResponse["data"] & { splitBreakdown: ExpenseSplitItemResource[] } =
    ExpenseResource.from({
      ...expense,
      groupName: group.name,
      groupBaseCurrency: group.base_currency,
      payer: userById.get(expense.paid_by) ?? buildFallbackUserResource(expense.paid_by),
    });
  return { data };
}

async function update(rawInput: unknown): Promise<UpdateExpenseResponse> {
  const request: UpdateExpenseRequest = parseInput(
    z.object({
      groupId: z.uuid(),
      expenseId: z.uuid(),
      paidBy: z.uuid().optional(),
      description: z.string().trim().min(1).max(500).optional(),
      category: z.string().trim().min(1).max(80).optional(),
      amountCents: z.number().int().refine((v: number): boolean => Number.isSafeInteger(v) && v > 0).optional(),
      expenseDate: z.string().trim().refine(isValidIsoDateOrDateTime).optional(),
      splitMethod: z.enum([SPLIT_METHOD.EQUAL, SPLIT_METHOD.PERCENTAGE, SPLIT_METHOD.EXACT, SPLIT_METHOD.SHARES]).optional(),
      splitBreakdown: z.array(z.object({
        userId: z.uuid(),
        shareCents: z.number().int().refine((v: number): boolean => Number.isSafeInteger(v)),
        percentage: z.number().min(0).max(100).optional(),
        shares: z.number().min(0).optional(),
      })).optional(),
      receiptUrl: z.string().max(2048).nullable().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupMember(
    async () => userId,
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  const [existing, membersRes, group] = await Promise.all([
    expensesService.getById(request.expenseId, request.groupId),
    groupMembersService.listByGroup(request.groupId),
    expensesService.getGroupById(request.groupId).catch(
      (err: unknown): Awaited<ReturnType<typeof expensesService.getGroupById>> | null => {
        if (err instanceof RecordNotFoundError) return null;
        throw err;
      },
    ),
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
    ? resolveSplitBreakdown({
        amountCents: nextAmountCents,
        splitMethod: nextSplitMethod,
        splitBreakdown:
          request.splitBreakdown && request.splitBreakdown.length > 0
            ? toSplitBreakdownItems(request.splitBreakdown)
            : nextSplitMethod === SPLIT_METHOD.EQUAL
              ? computeEqualSplit({
                  amountCents: nextAmountCents,
                  paidBy: nextPaidBy,
                  participantIds: activeMemberIds,
                })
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
    p_split_breakdown: resolvedBreakdown
      ? (resolvedBreakdown as unknown as Record<string, unknown> | unknown[] | string | number | boolean | null)
      : null,
    p_receipt_url: request.receiptUrl !== undefined ? request.receiptUrl : null,
    p_clear_receipt_url: request.receiptUrl === null,
  });

  const userById = await hydrateMapById(
    [updated.paid_by],
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );
  return {
    data: ExpenseResource.from({
      ...updated,
      groupName: group?.name ?? EXPENSE_DEFAULTS.FALLBACK_GROUP_NAME,
      groupBaseCurrency: group?.base_currency ?? updated.currency,
      payer: userById.get(updated.paid_by) ?? buildFallbackUserResource(updated.paid_by),
    }),
  };
}

async function remove(rawInput: unknown): Promise<DeleteExpenseResponse> {
  const request = parseInput(z.object({ groupId: z.uuid(), expenseId: z.uuid() }), rawInput);
  const userId = await sessionService.getUserId();
  await assertActiveGroupMember(
    async () => userId,
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );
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

export const expensesController = { list, create, update, remove };
