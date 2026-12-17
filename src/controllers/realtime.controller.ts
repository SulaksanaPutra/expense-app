import { z } from "zod";
import {
  type PollRealtimeEventsResponse,
  RealtimeEventsResource,
} from "@/dto/realtime";
import { assertActiveGroupMember } from "@/lib/auth/guards";
import {
  AccessDeniedError,
  ERROR_DETAIL_CODES,
  RecordNotFoundError,
} from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { realtimeService } from "@/services/realtime.service";
import { sessionService } from "@/services/session.service";
import { BOOLEAN_STRING } from "@/types";
import { ALL_GROUPS_VALUE } from "@/utils/cycles";

async function poll(
  rawInput: unknown = {},
): Promise<PollRealtimeEventsResponse> {
  const input = parseInput(
    z
      .object({
        groupId: z.string().optional(),
        since: z.string().nullable().optional(),
        stream: z
          .union([
            z.boolean(),
            z
              .enum([BOOLEAN_STRING.TRUE, BOOLEAN_STRING.FALSE])
              .transform((v) => v === BOOLEAN_STRING.TRUE),
          ])
          .optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const rawGroupId = input.groupId?.trim() ?? "";
  const groupId =
    rawGroupId.length > 0 && rawGroupId !== ALL_GROUPS_VALUE
      ? rawGroupId
      : undefined;

  if (groupId) {
    try {
      await assertActiveGroupMember(
        async () => userId,
        (uid) => groupMembersService.getByGroupAndUser(groupId, uid),
        ERROR_DETAIL_CODES.FORBIDDEN,
      );
    } catch (err) {
      if (err instanceof RecordNotFoundError) {
        throw new AccessDeniedError({ code: ERROR_DETAIL_CODES.FORBIDDEN });
      }
      throw err;
    }
  }

  const result = await realtimeService.poll({
    userId,
    groupId,
    since: input.since,
  });

  return {
    data: RealtimeEventsResource.from(result),
    meta: {
      lastSyncedAt: result.serverTime,
    },
  };
}

export const realtimeController = {
  poll,
};
