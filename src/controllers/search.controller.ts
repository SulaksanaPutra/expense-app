import { z } from "zod";
import { SearchResource, type SearchResponse } from "@/dto/search";
import { RecordNotFoundError } from "@/lib/errors";
import {
  buildSearchExpenseMatches,
  filterSearchGroups,
  sanitizeSearchQuery,
} from "@/lib/search";
import { parseInput } from "@/lib/validation";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { GROUP_STATUS, MEMBER_STATUS } from "@/types";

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

  const { rawQuery, cleaned } = sanitizeSearchQuery(request.q);
  let activeGroupIds: string[] = [];
  try {
    const memberships = await groupMembersService.listByUser(userId);
    activeGroupIds = memberships
      .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
      .map((m) => m.group_id);
  } catch (err) {
    if (!(err instanceof RecordNotFoundError)) {
      throw err;
    }
  }

  if (activeGroupIds.length === 0) {
    return {
      data: SearchResource.from({ groups: [], expenses: [] }),
    };
  }

  const groups = await groupsService.listByIds(activeGroupIds);

  const activeGroups = groups.filter(
    (g) => g.status !== GROUP_STATUS.ARCHIVED,
  );
  if (activeGroups.length === 0) {
    return {
      data: SearchResource.from({ groups: [], expenses: [] }),
    };
  }

  const groupMap = new Map(activeGroups.map((g) => [g.id, g]));
  const matchingGroups = filterSearchGroups(activeGroups, rawQuery);

  if (rawQuery.trim().length > 0 && cleaned.length === 0) {
    return {
      data: SearchResource.from({
        groups: matchingGroups,
        expenses: [],
      }),
    };
  }

  const listResult = await expensesService.list({
    searchQuery: cleaned || undefined,
    pageSize: 50,
  });
  const expenses = listResult.expenses;

  const scopedExpenses = expenses
    .filter((e) => groupMap.has(e.group_id))
    .slice(0, 8);

  return {
    data: SearchResource.from({
      groups: matchingGroups,
      expenses: buildSearchExpenseMatches(scopedExpenses, groupMap),
    }),
  };
}

export const searchController = {
  search,
};
