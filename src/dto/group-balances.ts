import { createTransformer } from "@/lib/transform";
import type { GroupBalance } from "@/types";
import type {
  ApiResponse,
  CurrencyCode,
  IsoDateString,
  Uuid,
} from "./common";
import type { UserResource } from "./users";

export interface ListGroupBalancesRequest {
  groupId?: Uuid;
}

export interface ListGroupBalancesOutput {
  balances: GroupBalance[];
}

export interface GroupBalanceResource {
  groupId: Uuid;
  userId: Uuid;
  user: UserResource;
  currency: CurrencyCode;
  balanceCents: number;
  unsettledExpenseCount: number;
  updatedAt: IsoDateString;
}

export type GroupBalanceSource = GroupBalance & {
  user: UserResource;
};

export const GroupBalanceResource = createTransformer<
  GroupBalanceSource,
  GroupBalanceResource
>("GroupBalanceResource", {
  groupId: "group_id",
  userId: "user_id",
  user: "user",
  currency: "currency",
  balanceCents: "balance_cents",
  unsettledExpenseCount: "unsettled_expense_count",
  updatedAt: "updated_at",
});

export type ListGroupBalancesResponse = ApiResponse<
  GroupBalanceResource[],
  { groupId?: Uuid; totalCount?: number }
>;
