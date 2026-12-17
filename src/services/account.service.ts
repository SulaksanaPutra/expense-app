import type {
  AccountGroupBalanceOutput,
  GetAccountStatusOutput,
} from "@/dto/account";
import { DatabaseOperationError, ERROR_DETAIL_CODES } from "@/lib/errors";
import { queryGroupBalancesByUser } from "@/services/readers/group-balances";
import { queryGroupMembersByUser } from "@/services/readers/group-members";
import { queryGroupsByIds } from "@/services/readers/groups";
import { sessionService } from "@/services/session.service";
import { COMMON_DEFAULT, GROUP_STATUS } from "@/types";

async function getStatus(userId: string): Promise<GetAccountStatusOutput> {
  const supabase = await sessionService.getClient();
  const [memberships, groupBalances] = await Promise.all([
    queryGroupMembersByUser(supabase, userId),
    queryGroupBalancesByUser(supabase, userId),
  ]);

  const uniqueGroupIds = Array.from(
    new Set(memberships.map((membership) => membership.group_id).filter(Boolean)),
  );
  const groups =
    uniqueGroupIds.length > 0
      ? await queryGroupsByIds(supabase, uniqueGroupIds)
      : [];

  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const balanceByGroup = groupBalances.reduce((acc, row) => {
    const current = acc.get(row.group_id) ?? 0;
    acc.set(row.group_id, current + Math.trunc(Number(row.balance_cents)));
    return acc;
  }, new Map<string, number>());

  const balances: AccountGroupBalanceOutput[] = memberships.map(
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
    canDelete: balances.every((balance) => balance.balanceCents === 0),
    balances,
  };
}

async function remove(userId: string): Promise<void> {
  const adminClient = await sessionService.getAdminClient();
  const result = await adminClient.auth.admin.deleteUser(userId);
  if (result.error) {
    throw new DatabaseOperationError({
      code: ERROR_DETAIL_CODES.AUTH_USER_DELETE_FAILED,
    });
  }
}

export const accountService = {
  getStatus,
  remove,
};
