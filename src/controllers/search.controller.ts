import { z } from "zod";
import {
  type SearchExpenseMatchResource,
  SearchResource,
  type SearchResponse,
} from "@/dto/search";
import { parseInput } from "@/lib/validation";
import { groupMembersService } from "@/services/group-members.service";
import { searchService } from "@/services/search.service";
import { sessionService } from "@/services/session.service";
import { MEMBER_STATUS } from "@/types";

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
  const memberships = await groupMembersService.listByUser(userId);
  const activeGroupIds = memberships
    .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
    .map((m) => m.group_id);

  if (activeGroupIds.length === 0) {
    return {
      data: SearchResource.from({ groups: [], expenses: [] }),
    };
  }

  const results = await searchService.search(activeGroupIds, request.q ?? "");

  const data = SearchResource.from(results);
  const expenseResults: SearchExpenseMatchResource[] = data.expenses;
  return { data: { ...data, expenses: expenseResults } };
}

export const searchController = {
  search,
};
