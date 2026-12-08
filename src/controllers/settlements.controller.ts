import { z } from "zod";
import { paginateItems } from "@/controllers/pagination";
import type {
  ConfirmSettlementRequest,
  ConfirmSettlementResponse,
  CreateSettlementRequest,
  CreateSettlementResponse,
  DeleteSettlementRequest,
  DeleteSettlementResponse,
  ListSettlementsRequest,
  ListSettlementsResponse,
  SettlementResource,
} from "@/dto/settlements";
import { ValidationError } from "@/lib/errors";
import {
  confirmSettlement,
  createSettlement,
  deleteSettlement,
  listSettlements,
} from "@/services/settlements.service";
import type { Settlement } from "@/types";

const paymentRailSchema = z.enum([
  "VENMO",
  "ZELLE",
  "CASH_APP",
  "CASH",
  "BANK_SETTLEMENT",
  "AUTO_SETTLED",
  "APPLE_CARD",
  "OTHER",
]);

const listSettlementsInputSchema = z
  .object({
    groupId: z.string().min(1),
    cycleSlug: z.string().optional(),
    cycle: z.string().optional(),
    page: z.coerce.number().int().positive().optional(),
    pageSize: z.coerce.number().int().positive().optional(),
  })
  .transform(
    (v): ListSettlementsRequest => ({
      groupId: v.groupId,
      cycleSlug: v.cycleSlug ?? v.cycle,
      page: v.page,
      pageSize: v.pageSize,
    }),
  );

const createSettlementInputSchema: z.ZodType<CreateSettlementRequest> = z.object(
  {
    groupId: z.string().min(1),
    payerId: z.string().min(1),
    recipientId: z.string().min(1),
    amountCents: z.number().int().positive(),
    paymentRail: paymentRailSchema.optional(),
    settlementHandleId: z.string().nullable().optional(),
  },
);

const confirmSettlementInputSchema: z.ZodType<ConfirmSettlementRequest> =
  z.object({
    groupId: z.string().min(1),
    settlementId: z.string().min(1),
  });

const deleteSettlementInputSchema: z.ZodType<DeleteSettlementRequest> =
  z.object({
    groupId: z.string().min(1),
    settlementId: z.string().min(1),
  });

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

export function mapSettlementToResource(
  settlement: Settlement,
): SettlementResource {
  return {
    id: settlement.id,
    groupId: settlement.group_id,
    payerId: settlement.payer_id,
    recipientId: settlement.recipient_id,
    amountCents: settlement.amount_cents,
    currency: settlement.currency,
    paymentRail: settlement.payment_rail,
    settlementHandleId: settlement.settlement_handle_id,
    status: settlement.status ?? "CONFIRMED",
    confirmedBy: settlement.confirmed_by ?? null,
    confirmedAt: settlement.confirmed_at ?? null,
    settledAt: settlement.settled_at,
  };
}

export async function listSettlementsController(
  rawInput: unknown,
): Promise<ListSettlementsResponse> {
  const request = parseOrThrow(listSettlementsInputSchema, rawInput);
  const output = await listSettlements(request);

  const paginated = paginateItems(output.settlements, request);
  return {
    data: paginated.items.map(mapSettlementToResource),
    meta: {
      pagination: paginated.pagination,
    },
  };
}

export async function createSettlementController(
  rawInput: unknown,
): Promise<CreateSettlementResponse> {
  const request = parseOrThrow(createSettlementInputSchema, rawInput);
  const output = await createSettlement(request);

  return {
    data: mapSettlementToResource(output.settlement),
  };
}

export async function confirmSettlementController(
  rawInput: unknown,
): Promise<ConfirmSettlementResponse> {
  const request = parseOrThrow(confirmSettlementInputSchema, rawInput);
  const output = await confirmSettlement(request);

  return {
    data: mapSettlementToResource(output.settlement),
  };
}

export async function deleteSettlementController(
  rawInput: unknown,
): Promise<DeleteSettlementResponse> {
  const request = parseOrThrow(deleteSettlementInputSchema, rawInput);
  const output = await deleteSettlement(request);

  return {
    data: output,
  };
}
