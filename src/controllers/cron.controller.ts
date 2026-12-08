import { z } from "zod";
import {
  CycleResetRunResource,
  type RunCycleResetCronResponse,
} from "@/dto/cron";
import { parseInput } from "@/lib/validation";
import { runCycleResetCron } from "@/services/cron.service";

export async function runCycleResetCronController(
  rawInput: unknown = {},
): Promise<RunCycleResetCronResponse> {
  const input = parseInput(
    z
      .object({
        bearerToken: z.string().nullable().optional(),
        runDate: z.string().optional(),
        groupId: z.string().uuid().optional(),
        nowIso: z.string().optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await runCycleResetCron({
    bearerToken: input.bearerToken,
    runDate: input.runDate,
    groupId: input.groupId,
    nowIso: input.nowIso,
  });

  return {
    data: CycleResetRunResource.from(result),
  };
}
