import { z } from "zod";
import type { SearchResponse } from "@/dto/search";
import { ValidationError } from "@/lib/errors";
import { searchWorkspace } from "@/services/search.service";

const searchSchema = z
  .object({
    q: z.string().max(100).optional(),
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

export async function searchWorkspaceController(
  rawInput: unknown = {},
): Promise<SearchResponse> {
  const request = parseInput(searchSchema, rawInput);
  const result = await searchWorkspace(request);

  return {
    data: {
      groups: result.groups,
      expenses: result.expenses,
    },
  };
}
