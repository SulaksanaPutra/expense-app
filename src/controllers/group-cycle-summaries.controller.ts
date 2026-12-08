import { z } from "zod";
import {
  GroupCycleSummaryResource,
  type ListGroupCycleSummariesResponse,
} from "@/dto/group-cycle-summaries";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupCycleSummariesService } from "@/services/group-cycle-summaries.service";
import type { GroupCycleSummary } from "@/types";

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

  let summaries: GroupCycleSummary[];
  try {
    summaries = request.cycleSlug
      ? [
          await groupCycleSummariesService.getByGroupAndCycle(
            request.groupId,
            request.cycleSlug,
          ),
        ]
      : await groupCycleSummariesService.listByGroup(request.groupId);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          groupId: request.groupId,
          ...(request.cycleSlug ? { cycleSlug: request.cycleSlug } : {}),
          totalCount: 0,
        },
      };
    }
    throw err;
  }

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
