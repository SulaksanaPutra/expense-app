import { z } from "zod";
import {
  type SearchExpenseMatchResource,
  SearchResource,
  type SearchResponse,
} from "@/dto/search";
import { parseInput } from "@/lib/validation";
import { searchService } from "@/services/search.service";
import { sessionService } from "@/services/session.service";

async function search(rawInput: unknown = {}): Promise<SearchResponse> {
  const request = parseInput(
    z
      .object({
        q: z.string().max(100).optional(),
      })
      .optional()
      .default({}),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const results = await searchService.search(userId, request.q ?? "");

  const data = SearchResource.from(results);
  const expenseResults: SearchExpenseMatchResource[] = data.expenses;
  return { data: { ...data, expenses: expenseResults } };
}

export const searchController = {
  search,
};
