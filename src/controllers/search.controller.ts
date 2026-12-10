import { z } from "zod";
import {
  type SearchExpenseMatchOutput,
  type SearchExpenseMatchResource,
  type SearchGroupMatchOutput,
  SearchResource,
  type SearchResponse,
} from "@/dto/search";
import { RecordNotFoundError } from "@/lib/errors";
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

  const rawQuery = (request.q ?? "").slice(0, 100);
  const cleaned = rawQuery.replace(/[%_\\,()"]/g, " ").trim();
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
  const lowerQ = rawQuery.trim().toLowerCase();
  const matchingGroups: SearchGroupMatchOutput[] = activeGroups
    .filter(
      (g) =>
        !lowerQ ||
        g.name.toLowerCase().includes(lowerQ) ||
        g.slug.toLowerCase().includes(lowerQ),
    )
    .slice(0, 6)
    .map((g) => ({
      id: g.id,
      name: g.name,
      slug: g.slug,
      baseCurrency: g.base_currency,
      status: g.status,
    }));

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

  const expenseMatches: SearchExpenseMatchOutput[] = scopedExpenses.map((e) => {
    const group = groupMap.get(e.group_id);
    const anchorDay = group?.billing_cycle_anchor_day ?? 1;
    const parsed = new Date(e.expense_date);
    let cycleSlug: string;
    if (Number.isNaN(parsed.getTime())) {
      cycleSlug = new Date().toISOString().slice(0, 7);
    } else {
      const safeAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);
      const year = parsed.getUTCFullYear();
      const month = parsed.getUTCMonth();
      const day = parsed.getUTCDate();
      const effectiveDate =
        day >= safeAnchor
          ? new Date(Date.UTC(year, month, 1))
          : new Date(Date.UTC(year, month - 1, 1));
      const y = effectiveDate.getUTCFullYear();
      const m = String(effectiveDate.getUTCMonth() + 1).padStart(2, "0");
      cycleSlug = `${y}-${m}`;
    }

    return {
      id: e.id,
      groupId: e.group_id,
      groupName: group?.name ?? "Split Group",
      description: e.description,
      category: e.category,
      amountCents: Number(e.amount_cents),
      currency: e.currency,
      expenseDate: e.expense_date,
      cycleSlug,
    };
  });

  const data = SearchResource.from({
      groups: matchingGroups,
      expenses: expenseMatches,
    });
  const expenseResults: SearchExpenseMatchResource[] = data.expenses;
  return { data: { ...data, expenses: expenseResults } };
}

export const searchController = {
  search,
};
