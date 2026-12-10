import { z } from "zod";
import {
  ExpenseAdjustmentResource,
  type CreateExpenseAdjustmentRequest,
  type CreateExpenseAdjustmentResponse,
  type ListExpenseAdjustmentsResponse,
} from "@/dto/expense-adjustments";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { computeEqualSplit, resolveSplitBreakdown } from "@/lib/expense-splits";
import { buildFallbackUserResource, hydrateMapById } from "@/lib/hydration";
import { resolveLedgerSplit } from "@/lib/ledger-guards";
import { parseInput } from "@/lib/validation";
import { expenseAdjustmentsService } from "@/services/expense-adjustments.service";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import { SPLIT_METHOD } from "@/types";

async function list(
  rawInput: unknown,
): Promise<ListExpenseAdjustmentsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      expenseId: z.uuid().optional(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => sessionService.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );

  const adjustments = await expenseAdjustmentsService.list(request.groupId, {
    expenseId: request.expenseId,
  });

  const userById = await hydrateMapById(
    adjustments.map((adjustment) => adjustment.paid_by),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = ExpenseAdjustmentResource.fromMany(
    adjustments.map((adjustment) => ({
      ...adjustment,
      payer:
        userById.get(adjustment.paid_by) ??
        buildFallbackUserResource(adjustment.paid_by),
    })),
  );

  return {
    data,
    meta: {
      groupId: request.groupId,
      totalCount: data.length,
    },
  };
}

async function create(
  rawInput: unknown,
): Promise<CreateExpenseAdjustmentResponse> {
  const request: CreateExpenseAdjustmentRequest = parseInput(
    z.object({
      groupId: z.uuid(),
      expenseId: z.uuid(),
      paidBy: z.uuid().optional(),
      reason: z.string().min(1),
      deltaCents: z
        .number()
        .int()
        .refine((value) => value !== 0),
      splitMethod: z
        .enum([
          SPLIT_METHOD.EQUAL,
          SPLIT_METHOD.PERCENTAGE,
          SPLIT_METHOD.EXACT,
          SPLIT_METHOD.SHARES,
        ])
        .optional(),
      splitBreakdown: z
        .array(
          z.object({
            userId: z.uuid(),
            shareCents: z.number().int(),
            percentage: z.number().optional(),
            shares: z.number().optional(),
          }),
        )
        .optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  const [targetExpense, membersRes] = await Promise.all([
    expensesService.getById(request.expenseId, request.groupId),
    groupMembersService.listByGroup(request.groupId),
  ]);

  const { paidBy, splitMethod, breakdown } = resolveLedgerSplit(
    {
      members: membersRes.members,
      actorId: userId,
      paidBy: request.paidBy,
      amountCents: request.deltaCents,
      splitMethod: request.splitMethod,
      splitBreakdown: request.splitBreakdown,
      allowNegative: true,
    },
    {
      computeEqualSplit,
      resolveSplitBreakdown,
    },
  );

  const adjustment = await transactionsService.createExpenseAdjustmentAtomic({
    p_group_id: request.groupId,
    p_expense_id: request.expenseId,
    p_actor_id: userId,
    p_paid_by: paidBy,
    p_reason: request.reason.trim(),
    p_delta_cents: Math.trunc(request.deltaCents),
    p_currency: targetExpense.currency,
    p_split_method: splitMethod,
    p_split_breakdown: breakdown as unknown as Record<string, unknown> | unknown[] | string | number | boolean | null,
  });

  const userById = await hydrateMapById(
    [adjustment.paid_by],
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  return {
    data: ExpenseAdjustmentResource.from({
      ...adjustment,
      payer:
        userById.get(adjustment.paid_by) ??
        buildFallbackUserResource(adjustment.paid_by),
    }),
  };
}

export const expenseAdjustmentsController = {
  list,
  create,
};
