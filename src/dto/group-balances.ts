import { createTransformer } from "@/lib/transform";
import type { GroupBalance } from "@/types";
import type { ApiResponse } from "./common";
import type { UserResource } from "./users";

export interface GroupBalanceResource {
  groupId: string;
  userId: string;
  user: UserResource;
  currency: string;
  balanceCents: number;
  unsettledExpenseCount: number;
  updatedAt: string;
}

export const GroupBalanceResource = createTransformer<
  GroupBalance & { user: UserResource },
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
  { groupId?: string; totalCount?: number }
>;
