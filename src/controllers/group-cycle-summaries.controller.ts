import { z } from "zod";
import {
  GroupCycleSummaryResource,
  type ListGroupCycleSummariesResponse,
} from "@/dto/group-cycle-summaries";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { parseInput } from "@/lib/validation";
import { groupCycleSummariesService } from "@/services/group-cycle-summaries.service";
import { groupMembersService } from "@/services/group-members.service";
import { authSession } from "@/lib/auth/session";

async function list(
  rawInput: unknown = {},
): Promise<ListGroupCycleSummariesResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid().optional(),
      cycleSlug: z.string().trim().min(1).optional(),
    }),
    rawInput,
  );

  let summaries;
  if (request.groupId) {
    const targetGroupId = request.groupId;
    await assertActiveGroupMember(
      () => authSession.getUserId(),
      (userId) => groupMembersService.getByGroupAndUser(targetGroupId, userId),
    );
    summaries = await groupCycleSummariesService.list(targetGroupId, {
      cycleSlug: request.cycleSlug,
    });
  } else {
    const userId = await authSession.getUserId();
    const activeGroupIds =
      await groupMembersService.listActiveGroupIdsByUser(userId);

    if (activeGroupIds.length === 0) {
      return {
        data: [],
        meta: {
          ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
          totalCount: 0,
        },
      };
    }

    summaries = await groupCycleSummariesService.listByGroups(activeGroupIds, {
      cycleSlug: request.cycleSlug,
    });
  }

  const data = GroupCycleSummaryResource.fromMany(summaries);

  return {
    data,
    meta: {
      ...(request.groupId ? { groupId: request.groupId } : {}),
      ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
      totalCount: data.length,
    },
  };
}

export const groupCycleSummariesController = {
  list,
};
