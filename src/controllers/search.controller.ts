import { z } from "zod";
import { SearchResource, type SearchResponse } from "@/dto/search";
import { RecordNotFoundError } from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { expensesService } from "@/services/expenses.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { searchService } from "@/services/search.service";
import { sessionService } from "@/services/session.service";
import {
  GROUP_STATUS,
  MEMBER_STATUS,
  type Expense,
  type Group,
} from "@/types";

async function listActiveMemberships(userId: string): Promise<string[]> {
  try {
    const memberships = await groupMembersService.listByUser(userId);
    return memberships
      .filter((m) => m.status === MEMBER_STATUS.ACTIVE)
      .map((m) => m.group_id);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return [];
    }
    throw err;
  }
}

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

  const { rawQuery, cleaned } = searchService.sanitizeQuery(request.q);
  const activeGroupIds = await listActiveMemberships(userId);

  if (activeGroupIds.length === 0) {
    return {
      data: SearchResource.from({ groups: [], expenses: [] }),
    };
  }

  let groups: Group[] = [];
  try {
    groups = await groupsService.listByIds(activeGroupIds);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      groups = [];
    } else {
      throw err;
    }
  }

  const activeGroups = groups.filter(
    (g) => g.status !== GROUP_STATUS.ARCHIVED,
  );
  if (activeGroups.length === 0) {
    return {
      data: SearchResource.from({ groups: [], expenses: [] }),
    };
  }

  const groupMap = new Map(activeGroups.map((g) => [g.id, g]));
  const matchingGroups = searchService.filterGroups(activeGroups, rawQuery);

  if (rawQuery.trim().length > 0 && cleaned.length === 0) {
    return {
      data: SearchResource.from({
        groups: matchingGroups,
        expenses: [],
      }),
    };
  }

  let expenses: Expense[] = [];
  try {
    const listResult = await expensesService.list({
      searchQuery: cleaned || undefined,
      pageSize: 50,
    });
    expenses = listResult.expenses;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      expenses = [];
    } else {
      throw err;
    }
  }

  const scopedExpenses = expenses
    .filter((e) => groupMap.has(e.group_id))
    .slice(0, 8);

  return {
    data: SearchResource.from({
      groups: matchingGroups,
      expenses: searchService.buildExpenseMatches(scopedExpenses, groupMap),
    }),
  };
}

export const searchController = {
  search,
};
