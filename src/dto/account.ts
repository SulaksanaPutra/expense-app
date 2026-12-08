import { createTransformer } from "@/lib/transform";
import type { GroupStatus, MemberRole, MemberStatus } from "@/types";
import type { ApiResponse, CurrencyCode, Uuid } from "./common";

export interface DeleteAccountRequest {
  confirm?: boolean;
}

export interface AccountGroupBalanceItem {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  baseCurrency: CurrencyCode;
  memberStatus: MemberStatus;
  role: MemberRole;
  balanceCents: number;
}

export interface GetAccountStatusOutput {
  canDelete: boolean;
  balances: AccountGroupBalanceItem[];
}

export interface DeleteAccountOutput {
  deletedUserId: Uuid;
}

export interface AccountGroupBalanceResource {
  groupId: Uuid;
  groupName: string;
  groupStatus: GroupStatus;
  baseCurrency: CurrencyCode;
  memberStatus: MemberStatus;
  role: MemberRole;
  balanceCents: number;
}

export const AccountGroupBalanceResource = createTransformer<
  AccountGroupBalanceItem,
  AccountGroupBalanceResource
>("AccountGroupBalanceResource", {
  groupId: "groupId",
  groupName: "groupName",
  groupStatus: "groupStatus",
  baseCurrency: "baseCurrency",
  memberStatus: "memberStatus",
  role: "role",
  balanceCents: "balanceCents",
});

export interface AccountStatusResource {
  canDelete: boolean;
  balances: AccountGroupBalanceResource[];
  unsettledGroups: AccountGroupBalanceResource[];
}

export const AccountStatusResource = createTransformer<
  GetAccountStatusOutput,
  AccountStatusResource
>("AccountStatusResource", {
  canDelete: "canDelete",
  balances: (src) => AccountGroupBalanceResource.fromMany(src.balances),
  unsettledGroups: (src) =>
    AccountGroupBalanceResource.fromMany(
      src.balances.filter((balance) => balance.balanceCents !== 0),
    ),
});

export type GetAccountStatusResponse = ApiResponse<AccountStatusResource>;

export type DeleteAccountResponse = ApiResponse<{ deletedUserId: Uuid }>;
