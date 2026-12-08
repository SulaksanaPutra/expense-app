import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import { ValidationError } from "@/lib/errors";
import {
  type CycleResetRunOutput,
  runCycleResetCron,
} from "@/services/cron.service";

const runCycleResetCronSchema = z
  .object({
    bearerToken: z.string().nullable().optional(),
    runDate: z.string().optional(),
    date: z.string().optional(),
    groupId: z.string().uuid().optional(),
    nowIso: z.string().optional(),
  })
  .optional()
  .default({});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

export async function runCycleResetCronController(
  rawInput: unknown = {},
): Promise<ApiResponse<CycleResetRunOutput>> {
  const input = parseInput(runCycleResetCronSchema, rawInput);
  const result = await runCycleResetCron({
    bearerToken: input.bearerToken,
    runDate: input.runDate ?? input.date,
    groupId: input.groupId,
    nowIso: input.nowIso,
  });

  return {
    data: result,
  };
}
