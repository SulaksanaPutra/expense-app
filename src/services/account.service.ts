import type {
  AccountGroupBalanceItem,
  GetAccountStatusOutput,
} from "@/dto/account";
import { DatabaseOperationError } from "@/lib/errors";
import { sessionService } from "@/services/session.service";
import {
  GROUP_STATUS,
  type Group,
  type GroupBalance,
  type GroupMember,
} from "@/types";

function buildStatus(params: {
  memberships: GroupMember[];
  groups: Group[];
  groupBalances: GroupBalance[];
}): GetAccountStatusOutput {
  const groupsById = new Map<string, Group>(
    params.groups.map((group) => [group.id, group]),
  );

  const balanceByGroup = new Map<string, number>();
  for (const row of params.groupBalances) {
    const current = balanceByGroup.get(row.group_id) ?? 0;
    balanceByGroup.set(
      row.group_id,
      current + Math.trunc(Number(row.balance_cents)),
    );
  }

  const balances: AccountGroupBalanceItem[] = params.memberships.map(
    (membership) => {
      const group = groupsById.get(membership.group_id);
      return {
        groupId: membership.group_id,
        groupName: group?.name ?? "Split Group",
        groupStatus: group?.status ?? GROUP_STATUS.ACTIVE,
        baseCurrency: group?.base_currency ?? "USD",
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

async function deleteAuthUser(userId: string): Promise<void> {
  const adminClient = await sessionService.getAdminClient();
  const result = await adminClient.auth.admin.deleteUser(userId);
  if (result.error) {
    throw new DatabaseOperationError({ code: "AUTH_USER_DELETE_FAILED" });
  }
}

export const accountService = {
  buildStatus,
  deleteAuthUser,
};
