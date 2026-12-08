import { z } from "zod";
import { paginateItems } from "@/controllers/pagination";
import {
  SettlementResource,
  type ConfirmSettlementResponse,
  type CreateSettlementResponse,
  type DeleteSettlementResponse,
  type ListSettlementsResponse,
} from "@/dto/settlements";
import { parseInput } from "@/lib/validation";
import {
  confirmSettlement,
  createSettlement,
  deleteSettlement,
  listSettlements,
} from "@/services/settlements.service";

export async function listSettlementsController(
  rawInput: unknown,
): Promise<ListSettlementsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      cycleSlug: z.string().optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );
  const output = await listSettlements(request);

  const paginated = paginateItems(output.settlements, request);
  return {
    data: SettlementResource.fromMany(paginated.items),
    meta: {
      pagination: paginated.pagination,
    },
  };
}

export async function createSettlementController(
  rawInput: unknown,
): Promise<CreateSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      payerId: z.string().min(1),
      recipientId: z.string().min(1),
      amountCents: z.number().int().positive(),
      paymentRail: z
        .enum([
          "VENMO",
          "ZELLE",
          "CASH_APP",
          "CASH",
          "BANK_SETTLEMENT",
          "AUTO_SETTLED",
          "APPLE_CARD",
          "OTHER",
        ])
        .optional(),
      settlementHandleId: z.string().nullable().optional(),
    }),
    rawInput,
  );
  const output = await createSettlement(request);

  return {
    data: SettlementResource.from(output.settlement),
  };
}

export async function confirmSettlementController(
  rawInput: unknown,
): Promise<ConfirmSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      settlementId: z.string().min(1),
    }),
    rawInput,
  );
  const output = await confirmSettlement(request);

  return {
    data: SettlementResource.from(output.settlement),
  };
}

export async function deleteSettlementController(
  rawInput: unknown,
): Promise<DeleteSettlementResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      settlementId: z.string().min(1),
    }),
    rawInput,
  );
  const output = await deleteSettlement(request);

  return {
    data: output,
  };
}
