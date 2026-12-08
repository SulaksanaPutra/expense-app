import { createTransformer } from "@/lib/transform";
import type { GroupDebt } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type { UserResource } from "./users";

export interface ListGroupDebtsRequest {
  groupId?: Uuid;
}

export interface ListGroupDebtsOutput {
  debts: GroupDebt[];
}

export interface GroupDebtResource {
  id: Uuid;
  groupId: Uuid;
  payerId: Uuid;
  payer: UserResource;
  recipientId: Uuid;
  recipient: UserResource;
  amountCents: number;
  currency: CurrencyCode;
  updatedAt: IsoDateString;
}

export type GroupDebtSource = GroupDebt & {
  payer: UserResource;
  recipient: UserResource;
};

export const GroupDebtResource = createTransformer<
  GroupDebtSource,
  GroupDebtResource
>("GroupDebtResource", {
  id: "id",
  groupId: "group_id",
  payerId: "payer_id",
  payer: "payer",
  recipientId: "recipient_id",
  recipient: "recipient",
  amountCents: "amount_cents",
  currency: "currency",
  updatedAt: "updated_at",
});

export type ListGroupDebtsResponse = ApiResponse<
  GroupDebtResource[],
  { groupId?: Uuid; totalCount?: number }
>;
