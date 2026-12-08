import type {
  DeleteAccountRequest,
  DeleteAccountResponse,
  GetAccountStatusResponse,
} from "@/dto/account";
import type { ActionResult } from "@/dto/common";
import type { UserGroupBalanceResource } from "@/dto/group-members";
import { deleteAccount, getAccountStatus } from "@/services/account.service";

export async function getAccountStatusController(): Promise<
  ActionResult<GetAccountStatusResponse>
> {
  const result = await getAccountStatus();
  if (!result.ok) {
    return result;
  }

  const balances: UserGroupBalanceResource[] = result.data.balances.map(
    (b) => ({
      groupId: b.groupId,
      groupName: b.groupName,
      groupStatus: b.groupStatus,
      baseCurrency: b.baseCurrency,
      memberStatus: b.memberStatus,
      role: b.role,
      netBalanceCents: b.netBalanceCents,
      formattedBalance: b.formattedBalance,
    }),
  );

  const unsettledGroups = balances.filter((b) => b.netBalanceCents !== 0);

  return {
    ok: true,
    data: {
      data: {
        canDelete: result.data.canDelete,
        balances,
        unsettledGroups,
      },
    },
  };
}

export async function deleteAccountController(
  request: DeleteAccountRequest = {},
): Promise<ActionResult<DeleteAccountResponse>> {
  const result = await deleteAccount(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        deletedUserId: result.data.deletedUserId,
      },
    },
  };
}
