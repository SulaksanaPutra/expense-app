import { z } from "zod";
import {
  type ConfirmSettlementResponse,
  type CreateSettlementRequest,
  type CreateSettlementResponse,
  type DeleteSettlementResponse,
  type ListSettlementsResponse,
  SettlementResource,
} from "@/dto/settlements";
import { UserResource } from "@/dto/users";
import { buildPaginationMeta } from "@/lib/api/pagination";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { settlementsService } from "@/services/settlements.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import {
  COMMON_DEFAULT,
  GROUP_STATUS,
  MEMBER_STATUS,
  PAYMENT_RAIL,
} from "@/types";

async function list(
  rawInput: unknown = {},
): Promise<ListSettlementsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().trim().min(1).max(128).optional(),
      cycleSlug: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  let activeGroupIds: string[] | undefined;
  if (request.groupId) {
    const targetGroupId = request.groupId;
    await assertActiveGroupMember(
      () => authSession.getUserId(),
      (userId) => groupMembersService.getByGroupAndUser(targetGroupId, userId),
    );
  } else {
    const userId = await authSession.getUserId();
    const memberships = await groupMembersService.listByUser(userId);
    const memberGroupIds = memberships
      .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
      .map((m) => m.group_id);
    activeGroupIds =
      memberGroupIds.length > 0
        ? (await groupsService.listByIds(memberGroupIds))
            .filter((g) => g.status === GROUP_STATUS.ACTIVE)
            .map((g) => g.id)
        : [];
    if (activeGroupIds.length === 0) {
      return {
        data: [],
        meta: {
          pagination: buildPaginationMeta(0, request.page, request.pageSize),
          totalCount: 0,
        },
      };
    }
  }

  const output = await settlementsService.list({
    ...request,
    ...(activeGroupIds ? { groupIds: activeGroupIds } : {}),
  });

  const userById = await hydrateMapById(
    output.settlements.flatMap((s) => [s.payer_id, s.recipient_id]),
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );

  return {
    data: SettlementResource.fromMany(
      output.settlements.map((settlement) => ({
        ...settlement,
        payer:
          userById.get(settlement.payer_id) ??
          buildFallbackUserResource(settlement.payer_id),
        recipient:
          userById.get(settlement.recipient_id) ??
          buildFallbackUserResource(settlement.recipient_id),
      })),
    ),
    meta: {
      pagination: buildPaginationMeta(
        output.totalCount,
        request.page,
        request.pageSize,
      ),
      ...(request.groupId ? { groupId: request.groupId } : {}),
      totalCount: output.totalCount,
    },
  };
}

async function create(rawInput: unknown): Promise<CreateSettlementResponse> {
  const request: CreateSettlementRequest = parseInput(
    z.object({
      groupId: z.string().trim().min(1).max(128),
      payerId: z.string().trim().min(1).max(128),
      recipientId: z.string().trim().min(1).max(128),
      amountCents: z
        .number()
        .int()
        .refine((v: number): boolean => Number.isSafeInteger(v) && v > 0),
      currency: z
        .string()
        .trim()
        .regex(/^[A-Za-z]{3}$/)
        .transform((v: string): string => v.toUpperCase())
        .optional(),
      paymentRail: z
        .enum([
          PAYMENT_RAIL.VENMO,
          PAYMENT_RAIL.ZELLE,
          PAYMENT_RAIL.CASH_APP,
          PAYMENT_RAIL.CASH,
          PAYMENT_RAIL.BANK_SETTLEMENT,
          PAYMENT_RAIL.AUTO_SETTLED,
          PAYMENT_RAIL.APPLE_CARD,
          PAYMENT_RAIL.OTHER,
        ])
        .optional(),
      settlementHandleId: z.string().trim().max(128).nullable().optional(),
    }),
    rawInput,
  );

  const userId = await authSession.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  const settlement = await transactionsService.createSettlementAtomic({
    p_group_id: request.groupId,
    p_actor_id: userId,
    p_payer_id: request.payerId,
    p_recipient_id: request.recipientId,
    p_amount_cents: Math.trunc(request.amountCents),
    p_currency: request.currency ?? COMMON_DEFAULT.CURRENCY,
    p_payment_rail: request.paymentRail ?? PAYMENT_RAIL.OTHER,
    p_settlement_handle_id: request.settlementHandleId ?? null,
  });

  const userById = await hydrateMapById(
    [settlement.payer_id, settlement.recipient_id],
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );
  return {
    data: SettlementResource.from({
      ...settlement,
      payer:
        userById.get(settlement.payer_id) ??
        buildFallbackUserResource(settlement.payer_id),
      recipient:
        userById.get(settlement.recipient_id) ??
        buildFallbackUserResource(settlement.recipient_id),
    }),
  };
}

async function authorizeSettlementMember(groupId: string): Promise<string> {
  const userId = await authSession.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
  );
  return userId;
}

async function confirm(rawInput: unknown): Promise<ConfirmSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().trim().min(1).max(128),
      settlementId: z.string().trim().min(1).max(128),
    }),
    rawInput,
  );
  const userId = await authorizeSettlementMember(request.groupId);
  const settlement = await transactionsService.confirmSettlementAtomic({
    p_group_id: request.groupId,
    p_settlement_id: request.settlementId,
    p_actor_id: userId,
  });

  const userById = await hydrateMapById(
    [settlement.payer_id, settlement.recipient_id],
    (ids) => usersService.listByIds(ids),
    (users) => UserResource.fromMany(users),
  );
  return {
    data: SettlementResource.from({
      ...settlement,
      payer:
        userById.get(settlement.payer_id) ??
        buildFallbackUserResource(settlement.payer_id),
      recipient:
        userById.get(settlement.recipient_id) ??
        buildFallbackUserResource(settlement.recipient_id),
    }),
  };
}

async function remove(rawInput: unknown): Promise<DeleteSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().trim().min(1).max(128),
      settlementId: z.string().trim().min(1).max(128),
    }),
    rawInput,
  );
  const userId = await authorizeSettlementMember(request.groupId);
  const deleted = await transactionsService.deleteSettlementAtomic({
    p_group_id: request.groupId,
    p_settlement_id: request.settlementId,
    p_actor_id: userId,
  });

  return {
    data: {
      settlementId: deleted.id,
      deletedAt: new Date().toISOString(),
    },
  };
}

export const settlementsController = {
  list,
  create,
  confirm,
  remove,
};
