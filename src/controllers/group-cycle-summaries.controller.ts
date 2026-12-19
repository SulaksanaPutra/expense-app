import { z } from "zod";
import {
  GroupCycleSummaryResource,
  type ListGroupCycleSummariesResponse,
} from "@/dto/group-cycle-summaries";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { parseInput } from "@/lib/validation";
import { groupCycleSummariesService } from "@/services/group-cycle-summaries.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { authSession } from "@/lib/auth/session";
import { GROUP_STATUS, MEMBER_STATUS } from "@/types";

async function list(
  rawInput: unknown,
): Promise<ListGroupCycleSummariesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      cycleSlug: z.string().trim().min(1).optional(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => authSession.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );

  const summaries = await groupCycleSummariesService.list(request.groupId, {
    cycleSlug: request.cycleSlug,
  });

  const data = GroupCycleSummaryResource.fromMany(summaries);

  return {
    data,
    meta: {
      groupId: request.groupId,
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
      totalCount: data.length,
    },
  };
}

async function listByActiveGroups(
  rawInput: unknown = {},
): Promise<ListGroupCycleSummariesResponse> {
  const request = parseInput(
    z.object({
      cycleSlug: z.string().trim().min(1).optional(),
    }),
    rawInput,
  );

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
        ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
        totalCount: 0,
      },
    };
  }

  const summaries = await groupCycleSummariesService.listByGroups(
    activeGroupIds,
    {
      cycleSlug: request.cycleSlug,
    },
  );
  const data = GroupCycleSummaryResource.fromMany(summaries);

  return {
    data,
    meta: {
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
      totalCount: data.length,
    },
  };
}

export const groupCycleSummariesController = {
  list,
  listByActiveGroups,
};
