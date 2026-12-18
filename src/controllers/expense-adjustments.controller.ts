import { z } from "zod";
import {
  type CreateExpenseAdjustmentRequest,
  type CreateExpenseAdjustmentResponse,
  ExpenseAdjustmentResource,
  type ListExpenseAdjustmentsResponse,
} from "@/dto/expense-adjustments";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import {
  computeEqualSplit,
  resolveSplitBreakdown,
} from "@/lib/transform/expense-splits";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { expenseAdjustmentsService } from "@/services/expense-adjustments.service";
import { groupMembersService } from "@/services/group-members.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import { SPLIT_METHOD } from "@/types";

async function list(
  rawInput: unknown,
): Promise<ListExpenseAdjustmentsResponse> {
  const request = parseInput(
    z.object({ groupId: z.uuid(), expenseId: z.uuid().optional() }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => authSession.getUserId(),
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
      reason: z.string().trim().min(1).max(500),
      deltaCents: z
        .number()
        .int()
        .refine((v: number): boolean => Number.isSafeInteger(v) && v !== 0),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .transform((v: string): string => v.toUpperCase()),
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
            shareCents: z
              .number()
              .int()
              .refine((v: number): boolean => Number.isSafeInteger(v)),
            percentage: z.number().min(0).max(100).optional(),
            shares: z.number().min(0).optional(),
          }),
        )
        .optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  const membersRes = await groupMembersService.listByGroup(request.groupId);

  const { paidBy, splitMethod, breakdown } =
    expenseAdjustmentsService.resolveLedgerSplit(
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
    p_currency: request.currency,
    p_split_method: splitMethod,
    p_split_breakdown: breakdown as unknown as
      Record<string, unknown> | unknown[] | string | number | boolean | null,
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
