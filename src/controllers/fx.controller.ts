import { z } from "zod";
import type { GetFxRateResponse } from "@/dto/fx";
import { ValidationError } from "@/lib/errors";
import { getFxRate } from "@/services/fx.service";

const getFxRateSchema = z.object({
  from: z.string().min(3).max(3).default("USD"),
  to: z.string().min(3).max(3).default("USD"),
});

function parseInput<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstMessage =
      parsed.error.issues[0]?.message || "Request validation failed.";
    throw new ValidationError(firstMessage, parsed.error.flatten());
  }
  return parsed.data;
}

export async function getFxRateController(
  rawInput: unknown,
): Promise<GetFxRateResponse> {
  const request = parseInput(getFxRateSchema, rawInput);
  const result = await getFxRate(request);

  return {
    data: {
      from: result.from,
      to: result.to,
      rate: result.rate,
      source: result.source,
      isFallback: result.isFallback,
    },
  };
}
