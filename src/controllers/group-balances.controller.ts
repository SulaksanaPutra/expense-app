import { z } from "zod";
import {
  GroupBalanceResource,
  type ListGroupBalancesResponse,
} from "@/dto/group-balances";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { authSession } from "@/lib/auth/session";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { groupBalancesService } from "@/services/group-balances.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { usersService } from "@/services/users.service";
import { GROUP_STATUS, MEMBER_STATUS } from "@/types";

async function list(rawInput: unknown): Promise<ListGroupBalancesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => authSession.getUserId(),
    (uid) => groupMembersService.getByGroupAndUser(request.groupId, uid),
  );

  const balances = await groupBalancesService.listByGroup(request.groupId);

  const userById = await hydrateMapById(
    balances.map((balance) => balance.user_id),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = GroupBalanceResource.fromMany(
    balances.map((balance) => ({
      ...balance,
      user:
        userById.get(balance.user_id) ??
        buildFallbackUserResource(balance.user_id),
    })),
  );

  return {
    data,
    meta: {
      groupId: request.groupId,
      totalCount: data.length,
    },
  };
}

async function listByUser(): Promise<ListGroupBalancesResponse> {
  const userId = await authSession.getUserId();
  const balances = await groupBalancesService.listByUser(userId);

  const userById = await hydrateMapById(
    balances.map((balance) => balance.user_id),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = GroupBalanceResource.fromMany(
    balances.map((balance) => ({
      ...balance,
      user:
        userById.get(balance.user_id) ??
        buildFallbackUserResource(balance.user_id),
    })),
  );

  return {
    data,
    meta: {
      totalCount: data.length,
    },
  };
}

async function listByActiveGroups(): Promise<ListGroupBalancesResponse> {
  const userId = await authSession.getUserId();
  const memberships = await groupMembersService.listByUser(userId);
  const memberGroupIds = memberships
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.group_id);
  const activeGroupIds =
    memberGroupIds.length > 0
      ? (await groupsService.listByIds(memberGroupIds))
          .filter((g) => g.status === GROUP_STATUS.ACTIVE)
          .map((g) => g.id)
      : [];

  if (activeGroupIds.length === 0) {
    return {
      data: [],
      meta: {
        totalCount: 0,
      },
    };
  }

  const balances = await groupBalancesService.listByGroups(activeGroupIds);
  const userById = await hydrateMapById(
    balances.map((balance) => balance.user_id),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = GroupBalanceResource.fromMany(
    balances.map((balance) => ({
      ...balance,
      user:
        userById.get(balance.user_id) ??
        buildFallbackUserResource(balance.user_id),
    })),
  );

  return {
    data,
    meta: {
      totalCount: data.length,
    },
  };
}

export const groupBalancesController = {
  list,
  listByUser,
  listByActiveGroups,
};
