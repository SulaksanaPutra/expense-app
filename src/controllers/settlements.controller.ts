import { paginateItems } from "@/controllers/pagination";
import type { ActionResult } from "@/dto/common";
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
import {
  confirmSettlement,
  createSettlement,
  deleteSettlement,
  listSettlements,
} from "@/services/settlements.service";
import type { Settlement } from "@/types";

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
  request: ListSettlementsRequest,
): Promise<ActionResult<ListSettlementsResponse>> {
  const result = await listSettlements(request);
  if (!result.ok) {
    return result;
  }

  const paginated = paginateItems(result.data.settlements, request);
  return {
    ok: true,
    data: {
      data: paginated.items.map(mapSettlementToResource),
      meta: {
        pagination: paginated.pagination,
      },
    },
  };
}

export async function createSettlementController(
  request: CreateSettlementRequest,
): Promise<ActionResult<CreateSettlementResponse>> {
  const result = await createSettlement(request);
  if (!result.ok) {
    return result;
  }

  const resource = mapSettlementToResource(result.data.settlement);
  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function confirmSettlementController(
  request: ConfirmSettlementRequest,
): Promise<ActionResult<ConfirmSettlementResponse>> {
  const result = await confirmSettlement(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: mapSettlementToResource(result.data.settlement),
    },
  };
}

export async function deleteSettlementController(
  request: DeleteSettlementRequest,
): Promise<ActionResult<DeleteSettlementResponse>> {
  const result = await deleteSettlement(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data,
    },
  };
}
