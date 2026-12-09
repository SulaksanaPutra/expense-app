import { z } from "zod";
import {
  GroupCycleSummaryResource,
  type ListGroupCycleSummariesResponse,
} from "@/dto/group-cycle-summaries";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import { parseInput } from "@/lib/validation";
import { groupCycleSummariesService } from "@/services/group-cycle-summaries.service";
import { groupMembersService } from "@/services/group-members.service";
import { sessionService } from "@/services/session.service";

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
    () => sessionService.getUserId(),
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

export const groupCycleSummariesController = {
  list,
};
