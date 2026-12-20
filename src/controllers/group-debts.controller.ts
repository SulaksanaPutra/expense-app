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
import { authSession } from "@/lib/auth/session";
import { usersService } from "@/services/users.service";

async function list(rawInput: unknown = {}): Promise<ListGroupDebtsResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
    }),
    rawInput,
  );

  let debts;
  if (request.groupId) {
    const targetGroupId = request.groupId;
    await assertActiveGroupMember(
      () => authSession.getUserId(),
      (userId) => groupMembersService.getByGroupAndUser(targetGroupId, userId),
    );
    debts = await groupDebtsService.listByGroup(targetGroupId);
  } else {
    const userId = await authSession.getUserId();
    const activeGroupIds =
      await groupMembersService.listActiveGroupIdsByUser(userId);

    if (activeGroupIds.length === 0) {
      return {
        data: [],
        meta: {
          totalCount: 0,
        },
      };
    }

    debts = await groupDebtsService.listByGroups(activeGroupIds);
  }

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
      ...(request.groupId ? { groupId: request.groupId } : {}),
      totalCount: data.length,
    },
  };
}

export const groupDebtsController = {
  list,
};
