import { z } from "zod";
import {
  SettlementResource,
  type ConfirmSettlementResponse,
  type CreateSettlementRequest,
  type CreateSettlementResponse,
  type DeleteSettlementResponse,
  type ListSettlementsResponse,
} from "@/dto/settlements";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { buildFallbackUserResource, hydrateMapById } from "@/lib/hydration";
import { requireGroup } from "@/lib/ledger-guards";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { settlementsService } from "@/services/settlements.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import { PAYMENT_RAIL } from "@/types";

async function list(rawInput: unknown): Promise<ListSettlementsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => sessionService.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );

  const output = await settlementsService.list(request);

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
      groupId: request.groupId,
      totalCount: output.totalCount,
    },
  };
}

async function create(rawInput: unknown): Promise<CreateSettlementResponse> {
  const request: CreateSettlementRequest = parseInput(
    z.object({
      groupId: z.string().min(1),
      payerId: z.string().min(1),
      recipientId: z.string().min(1),
      amountCents: z.number().int().positive(),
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
      settlementHandleId: z.string().nullable().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );
  const group = await requireGroup(() =>
    groupsService.getById(request.groupId),
  );

  const settlement = await transactionsService.createSettlementAtomic({
    p_group_id: request.groupId,
    p_actor_id: userId,
    p_payer_id: request.payerId,
    p_recipient_id: request.recipientId,
    p_amount_cents: Math.trunc(request.amountCents),
    p_currency: group.base_currency,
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

async function parseAndAuthorizeSettlementAction(
  rawInput: unknown,
): Promise<{ groupId: string; settlementId: string; userId: string }> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      settlementId: z.string().min(1),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupMember(
    () => Promise.resolve(userId),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  return { ...request, userId };
}

async function confirm(rawInput: unknown): Promise<ConfirmSettlementResponse> {
  const { groupId, settlementId, userId } =
    await parseAndAuthorizeSettlementAction(rawInput);
  const settlement = await transactionsService.confirmSettlementAtomic({
    p_group_id: groupId,
    p_settlement_id: settlementId,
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

async function remove(
  rawInput: unknown,
): Promise<DeleteSettlementResponse> {
  const { groupId, settlementId, userId } =
    await parseAndAuthorizeSettlementAction(rawInput);
  const deleted = await transactionsService.deleteSettlementAtomic({
    p_group_id: groupId,
    p_settlement_id: settlementId,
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
