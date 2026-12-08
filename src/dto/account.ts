import { createTransformer } from "@/lib/transform";
import type { GroupStatus, MemberRole, MemberStatus } from "@/types";
import type { ApiResponse, CurrencyCode, Uuid } from "./common";
import type { UserGroupBalanceResource } from "./group-members";

export interface DeleteAccountRequest {
  confirm?: boolean;
}

export interface GetAccountStatusOutput {
  canDelete: boolean;
  balances: Array<{
    groupId: Uuid;
    groupName: string;
    groupStatus: GroupStatus;
    baseCurrency: CurrencyCode;
    memberStatus: MemberStatus;
    role: MemberRole;
    netBalanceCents: number;
    formattedBalance: string;
  }>;
}

export interface DeleteAccountOutput {
  deletedUserId: Uuid;
}

export interface AccountStatusResource {
  canDelete: boolean;
  balances: UserGroupBalanceResource[];
  unsettledGroups: UserGroupBalanceResource[];
}

export const AccountStatusResource = createTransformer<
  GetAccountStatusOutput,
  AccountStatusResource
>("AccountStatusResource", {
  canDelete: "canDelete",
  balances: "balances",
  unsettledGroups: (src) =>
    src.balances.filter((balance) => balance.netBalanceCents !== 0),
});

export type GetAccountStatusResponse = ApiResponse<AccountStatusResource>;

export type DeleteAccountResponse = ApiResponse<{ deletedUserId: Uuid }>;
