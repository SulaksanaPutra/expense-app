import { createTransformer } from "@/lib/transform";
import type { GroupDebt } from "@/types";
import type { ApiResponse } from "./common";
import type { UserResource } from "./users";

export interface GroupDebtResource {
  id: string;
  groupId: string;
  payerId: string;
  payer: UserResource;
  recipientId: string;
  recipient: UserResource;
  amountCents: number;
  currency: string;
  updatedAt: string;
}

export const GroupDebtResource = createTransformer<
  GroupDebt & {
    payer: UserResource;
    recipient: UserResource;
  },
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
  { groupId?: string; totalCount?: number }
>;
