import { z } from "zod";
import {
  AccountStatusResource,
  type DeleteAccountResponse,
  type GetAccountStatusResponse,
} from "@/dto/account";
import { buildAccountStatus } from "@/lib/account";
import { parseInput } from "@/lib/validation";
import { accountService } from "@/services/account.service";
import { groupBalancesService } from "@/services/group-balances.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { transactionsService } from "@/services/transactions.service";

async function getStatus(): Promise<GetAccountStatusResponse> {
  const userId = await sessionService.getUserId();
  const [memberships, groupBalances] = await Promise.all([
    groupMembersService.listByUser(userId),
    groupBalancesService.listByUser(userId),
  ]);

  const groupIds = memberships.map((membership) => membership.group_id);
  const groups =
    groupIds.length > 0 ? await groupsService.listByIds(groupIds) : [];

  const status = buildAccountStatus({
    memberships,
    groups,
    groupBalances,
  });

  return {
    data: AccountStatusResource.from(status),
  };
}

async function remove(
  rawInput: unknown = {},
): Promise<DeleteAccountResponse> {
  const request = parseInput(
    z
      .object({
        confirm: z.boolean().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  void request;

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
