import { assertPresentKey, createTransformer } from "@/lib/transform";
import type { PaymentRail, Settlement, SettlementStatus } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  PaginationMeta,
  PaginationRequest,
  Uuid,
} from "./common";
import type { UserResource } from "./users";

export interface ListSettlementsRequest extends PaginationRequest {
  groupId: Uuid;
  cycleSlug?: string;
}

export interface CreateSettlementRequest {
  groupId: Uuid;
  payerId: Uuid;
  recipientId: Uuid;
  amountCents: number;
  paymentRail?: PaymentRail;
  settlementHandleId?: Uuid | null;
}

export interface ConfirmSettlementRequest {
  groupId: Uuid;
  settlementId: Uuid;
}

export interface DeleteSettlementRequest {
  groupId: Uuid;
  settlementId: Uuid;
}

export interface ListSettlementsOutput {
  settlements: Settlement[];
  totalCount: number;
}

export interface CreateSettlementOutput {
  settlement: Settlement;
}

export interface ConfirmSettlementOutput {
  settlement: Settlement;
}

export interface DeleteSettlementOutput {
  settlementId: Uuid;
  deletedAt: IsoDateString;
}

export interface SettlementResource {
  id: Uuid;
  groupId: Uuid;
  payerId: Uuid;
  payer: UserResource;
  recipientId: Uuid;
  recipient: UserResource;
  amountCents: number;
  currency: CurrencyCode;
  paymentRail: PaymentRail;
  settlementHandleId: Uuid | null;
  status: SettlementStatus;
  confirmedBy: Uuid | null;
  confirmedAt: IsoDateString | null;
  settledAt: IsoDateString;
}

export type SettlementResourceSource = Settlement & {
  payer: UserResource;
  recipient: UserResource;
};

export const SettlementResource = createTransformer<
  SettlementResourceSource,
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
    assertPresentKey("SettlementResource", source, "status") as SettlementStatus,
  confirmedBy: (source) =>
    assertPresentKey("SettlementResource", source, "confirmed_by"),
  confirmedAt: (source) =>
    assertPresentKey("SettlementResource", source, "confirmed_at"),
  settledAt: "settled_at",
});

export type ListSettlementsResponse = ApiResponse<
  SettlementResource[],
  { pagination?: PaginationMeta; groupId?: Uuid; totalCount?: number }
>;

export type CreateSettlementResponse = ApiResponse<SettlementResource>;

export type ConfirmSettlementResponse = ApiResponse<SettlementResource>;

export type DeleteSettlementResponse = ApiResponse<{
  settlementId: Uuid;
  deletedAt: IsoDateString;
}>;
