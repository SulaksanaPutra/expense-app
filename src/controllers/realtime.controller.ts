import { z } from "zod";
import {
  type PollRealtimeEventsResponse,
  RealtimeEventsResource,
} from "@/dto/realtime";
import { parseInput } from "@/lib/validation";
import { pollRealtimeEvents } from "@/services/realtime.service";

export async function pollRealtimeEventsController(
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
            z.enum(["true", "false"]).transform((v) => v === "true"),
          ])
          .optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await pollRealtimeEvents({
    groupId: input.groupId,
    since: input.since ?? null,
  });

  return {
    data: RealtimeEventsResource.from(result),
    meta: {
      serverTime: new Date().toISOString(),
    },
  };
}
