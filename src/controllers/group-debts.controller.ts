import { z } from "zod";
import {
  GroupDebtResource,
  type ListGroupDebtsResponse,
} from "@/dto/group-debts";
import { UserResource } from "@/dto/users";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import {
  buildFallbackUserResource,
  hydrateMapById,
} from "@/lib/transform/hydration";
import { parseInput } from "@/lib/validation";
import { groupDebtsService } from "@/services/group-debts.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { authSession } from "@/lib/auth/session";
import { usersService } from "@/services/users.service";
import { GROUP_STATUS, MEMBER_STATUS } from "@/types";

async function list(rawInput: unknown): Promise<ListGroupDebtsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => authSession.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );

  const debts = await groupDebtsService.listByGroup(request.groupId);

  const userById = await hydrateMapById(
    debts.flatMap((debt) => [debt.payer_id, debt.recipient_id]),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = GroupDebtResource.fromMany(
    debts.map((debt) => ({
      ...debt,
      payer:
        userById.get(debt.payer_id) ?? buildFallbackUserResource(debt.payer_id),
      recipient:
        userById.get(debt.recipient_id) ??
        buildFallbackUserResource(debt.recipient_id),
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

async function listByActiveGroups(): Promise<ListGroupDebtsResponse> {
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

  const debts = await groupDebtsService.listByGroups(activeGroupIds);
  const userById = await hydrateMapById(
    debts.flatMap((debt) => [debt.payer_id, debt.recipient_id]),
    (ids) => usersService.listByIds(ids),
    (rows) => UserResource.fromMany(rows),
  );

  const data = GroupDebtResource.fromMany(
    debts.map((debt) => ({
      ...debt,
      payer:
        userById.get(debt.payer_id) ?? buildFallbackUserResource(debt.payer_id),
      recipient:
        userById.get(debt.recipient_id) ??
        buildFallbackUserResource(debt.recipient_id),
    })),
  );

  return {
    data,
    meta: {
      totalCount: data.length,
    },
  };
}

export const groupDebtsController = {
  list,
  listByActiveGroups,
};
