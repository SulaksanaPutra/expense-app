import { z } from "zod";
import {
  ExpenseAdjustmentResource,
  type CreateExpenseAdjustmentResponse,
  type ListExpenseAdjustmentsResponse,
} from "@/dto/expense-adjustments";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { expenseAdjustmentsService } from "@/services/expense-adjustments.service";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  MEMBER_STATUS,
  SPLIT_METHOD,
  type ExpenseAdjustment,
  type Json,
  type User,
} from "@/types";

function buildFallbackUserResource(userId: string): UserResource {
  return {
    id: userId,
    fullName: "Unknown User",
    email: "",
    avatarUrl: null,
  };
}

async function hydrateUsersMap(
  userIds: string[],
): Promise<Map<string, UserResource>> {
  const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
  if (uniqueIds.length === 0) {
    return new Map<string, UserResource>();
  }

  let users: User[];
  try {
    users = await usersService.listByIds(uniqueIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      users = [];
    } else {
      throw err;
    }
  }

  return new Map<string, UserResource>(
    users.map((user) => [user.id, UserResource.from(user)]),
  );
}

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

  let adjustments: ExpenseAdjustment[];
  try {
    adjustments = request.expenseId
      ? await expenseAdjustmentsService.listByExpense(
          request.groupId,
          request.expenseId,
        )
      : await expenseAdjustmentsService.listByGroup(request.groupId);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          groupId: request.groupId,
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  const userById = await hydrateUsersMap(
    adjustments.map((adjustment) => adjustment.paid_by),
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
  const request = parseInput(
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

  const [userId, targetExpense, membersRes] = await Promise.all([
    sessionService.getUserId(),
    expensesService.getById(request.expenseId, request.groupId),
    groupMembersService.listByGroup(request.groupId),
  ]);

  const activeMemberIds = membersRes.members
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.user_id);

  const paidBy = request.paidBy ?? userId;
  const splitMethod = request.splitMethod ?? SPLIT_METHOD.EQUAL;

  const rawBreakdown =
    request.splitBreakdown && request.splitBreakdown.length > 0
      ? request.splitBreakdown.map((item) => ({
          user_id: item.userId,
          share_cents: Math.trunc(item.shareCents),
          ...(item.percentage !== undefined
            ? { percentage: item.percentage }
            : {}),
          ...(item.shares !== undefined ? { shares: item.shares } : {}),
        }))
      : expensesService.computeEqualSplit({
          amountCents: request.deltaCents,
          paidBy,
          participantIds: activeMemberIds,
        });

  const breakdown = expensesService.resolveSplitBreakdown({
    amountCents: request.deltaCents,
    splitMethod,
    splitBreakdown: rawBreakdown,
    activeMemberIds,
    allowNegative: true,
    paidBy,
  });

  const adjustment = await transactionsService.createExpenseAdjustmentAtomic({
    p_group_id: request.groupId,
    p_expense_id: request.expenseId,
    p_actor_id: userId,
    p_paid_by: paidBy,
    p_reason: request.reason.trim(),
    p_delta_cents: Math.trunc(request.deltaCents),
    p_currency: targetExpense.currency,
    p_split_method: splitMethod,
    p_split_breakdown: breakdown as unknown as Json,
  });

  const userById = await hydrateUsersMap([adjustment.paid_by]);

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
