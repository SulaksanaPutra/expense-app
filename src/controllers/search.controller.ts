import { z } from "zod";
import { SearchResource, type SearchResponse } from "@/dto/search";
import { parseInput } from "@/lib/validation";
import { searchWorkspace } from "@/services/search.service";

export async function searchWorkspaceController(
  rawInput: unknown = {},
): Promise<SearchResponse> {
  const request = parseInput(
    z
      .object({
        q: z.string().max(100).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );
  const result = await searchWorkspace(request);

  return {
    data: SearchResource.from(result),
  };
}
