import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { PaymentRail, Settlement, SettlementStatus } from "@/types";
import type {
  ApiResponse,
  PaginationRequest,
  PaginationResponse,
} from "./common";
import type { UserResource } from "./users";

export interface ListSettlementsRequest extends PaginationRequest {
  groupId?: string;
  groupIds?: string[];
  cycleSlug?: string;
}

export interface CreateSettlementRequest {
  groupId: string;
  payerId: string;
  recipientId: string;
  amountCents: number;
  currency?: string;
  paymentRail?: PaymentRail;
  settlementHandleId?: string | null;
}

export interface ListSettlementsOutput {
  settlements: Settlement[];
  totalCount: number;
}

export interface SettlementResource {
  id: string;
  groupId: string;
  payerId: string;
  payer: UserResource;
  recipientId: string;
  recipient: UserResource;
  amountCents: number;
  currency: string;
  paymentRail: PaymentRail;
  settlementHandleId: string | null;
  status: SettlementStatus;
  confirmedBy: string | null;
  confirmedAt: string | null;
  settledAt: string;
}

export const SettlementResource = createTransformer<
  Settlement & {
    payer: UserResource;
    recipient: UserResource;
  },
  SettlementResource
>("SettlementResource", {
  id: "id",
  groupId: "group_id",
  payerId: "payer_id",
  payer: "payer",
  recipientId: "recipient_id",
  recipient: "recipient",
  amountCents: "amount_cents",
  currency: "currency",
  paymentRail: "payment_rail",
  settlementHandleId: "settlement_handle_id",
  status: (source): SettlementStatus =>
    assertPresentKey(
      "SettlementResource",
      source,
      "status",
    ) as SettlementStatus,
  confirmedBy: (source) =>
    assertPresentKey("SettlementResource", source, "confirmed_by") ?? null,
  confirmedAt: (source) =>
    assertPresentKey("SettlementResource", source, "confirmed_at") ?? null,
  settledAt: "settled_at",
});

export type ListSettlementsResponse = ApiResponse<
  SettlementResource[],
  { pagination?: PaginationResponse; groupId?: string; totalCount?: number }
>;

export type CreateSettlementResponse = ApiResponse<SettlementResource>;

export type ConfirmSettlementResponse = ApiResponse<SettlementResource>;

export type DeleteSettlementResponse = ApiResponse<{
  settlementId: string;
  deletedAt: string;
}>;
