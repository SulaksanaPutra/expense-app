import { z } from "zod";
import {
  SettlementResource,
  type ConfirmSettlementResponse,
  type CreateSettlementResponse,
  type DeleteSettlementResponse,
  type ListSettlementsOutput,
  type ListSettlementsResponse,
} from "@/dto/settlements";
import { UserResource } from "@/dto/users";
import { RecordNotFoundError } from "@/lib/errors";
import { buildPaginationMeta } from "@/lib/pagination";
import { parseInput } from "@/lib/validation";
import { listGroups } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { settlementsService } from "@/services/settlements.service";
import { transactionsService } from "@/services/transactions.service";
import { usersService } from "@/services/users.service";
import { PAYMENT_RAIL, type User } from "@/types";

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

  let output: ListSettlementsOutput;
  try {
    output = await settlementsService.list(request);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          pagination: buildPaginationMeta(0, request.page, request.pageSize),
          groupId: request.groupId,
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  const userById = await hydrateUsersMap(
    output.settlements.flatMap((s) => [s.payer_id, s.recipient_id]),
  );

  return {
    data: output.settlements.map((settlement) =>
      SettlementResource.from({
        ...settlement,
        payer:
          userById.get(settlement.payer_id) ??
          buildFallbackUserResource(settlement.payer_id),
        recipient:
          userById.get(settlement.recipient_id) ??
          buildFallbackUserResource(settlement.recipient_id),
      }),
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
  const request = parseInput(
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

  const [userId, groupsRes] = await Promise.all([
    sessionService.getUserId(),
    listGroups({ includeArchived: true }),
  ]);
  const group = groupsRes.groups.find((g) => g.id === request.groupId);
  if (!group) {
    throw new RecordNotFoundError({ code: "GROUP_NOT_FOUND" });
  }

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

  const userById = await hydrateUsersMap([
    settlement.payer_id,
    settlement.recipient_id,
  ]);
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

async function confirm(rawInput: unknown): Promise<ConfirmSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      settlementId: z.string().min(1),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const settlement = await transactionsService.confirmSettlementAtomic({
    p_group_id: request.groupId,
    p_settlement_id: request.settlementId,
    p_actor_id: userId,
  });

  const userById = await hydrateUsersMap([
    settlement.payer_id,
    settlement.recipient_id,
  ]);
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

async function deleteSettlement(
  rawInput: unknown,
): Promise<DeleteSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      settlementId: z.string().min(1),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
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
  delete: deleteSettlement,
};
