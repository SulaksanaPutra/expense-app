import { z } from "zod";
import {
  AccountStatusResource,
  type AccountGroupBalanceResource,
  type DeleteAccountResponse,
  type GetAccountStatusResponse,
} from "@/dto/account";
import { parseInput } from "@/lib/validation";
import { accountService } from "@/services/account.service";
import { groupBalancesService } from "@/services/group-balances.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";
import { COMMON_DEFAULT, GROUP_STATUS } from "@/types";

async function getStatus(): Promise<GetAccountStatusResponse> {
  const userId = await sessionService.getUserId();
  const [memberships, groupBalances] = await Promise.all([
    groupMembersService.listByUser(userId),
    groupBalancesService.listByUser(userId),
  ]);

  const groupIds = memberships.map((membership) => membership.group_id);
  const groups =
    groupIds.length > 0 ? await groupsService.listByIds(groupIds) : [];

  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const balanceByGroup = groupBalances.reduce((acc, row) => {
    const current = acc.get(row.group_id) ?? 0;
    acc.set(row.group_id, current + Math.trunc(Number(row.balance_cents)));
    return acc;
  }, new Map<string, number>());

  const balances: AccountGroupBalanceResource[] = memberships.map(
    (membership) => {
      const group = groupsById.get(membership.group_id);
      return {
        groupId: membership.group_id,
        groupName: group?.name ?? COMMON_DEFAULT.GROUP_NAME,
        groupStatus: group?.status ?? GROUP_STATUS.ACTIVE,
        baseCurrency: group?.base_currency ?? COMMON_DEFAULT.CURRENCY,
        memberStatus: membership.status,
        role: membership.role,
        balanceCents: balanceByGroup.get(membership.group_id) ?? 0,
      };
    },
  );

  return {
    data: AccountStatusResource.from({
      canDelete: balances.every((balance) => balance.balanceCents === 0),
      balances,
    }),
  };
}

async function remove(
  rawInput: unknown = {},
): Promise<DeleteAccountResponse> {
  parseInput(
    z
      .object({
        confirm: z.boolean().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await transactionsService.deleteAccountAtomic(userId);
  await accountService.remove(userId);

  return {
    data: {
      deletedUserId: userId,
    },
  };
}

export const accountController = {
  getStatus,
  remove,
};
