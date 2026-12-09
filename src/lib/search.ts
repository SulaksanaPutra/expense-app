import type {
  SearchExpenseMatchOutput,
  SearchGroupMatchOutput,
} from "@/dto/search";
import type { Expense, Group } from "@/types";
import { computeCycleSlugForDate } from "@/utils/cycles";

export function sanitizeSearchQuery(raw?: string): {
  rawQuery: string;
  cleaned: string;
} {
  const rawQuery = (raw ?? "").slice(0, 100);
  const cleaned = rawQuery.replace(/[%_\\,()"]/g, " ").trim();
  return { rawQuery, cleaned };
}

export function filterSearchGroups(
  groups: Group[],
  rawQuery: string,
): SearchGroupMatchOutput[] {
  const lowerQ = rawQuery.trim().toLowerCase();
  return groups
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
}

export function buildSearchExpenseMatches(
  expenses: Expense[],
  groupMap: Map<string, Group>,
): SearchExpenseMatchOutput[] {
  return expenses.map((e) => {
    const group = groupMap.get(e.group_id);
    const anchorDay = group?.billing_cycle_anchor_day ?? 1;
    return {
      id: e.id,
      groupId: e.group_id,
      groupName: group?.name ?? "Split Group",
      description: e.description,
      category: e.category,
      amountCents: Number(e.amount_cents),
      currency: e.currency,
      expenseDate: e.expense_date,
      cycleSlug: computeCycleSlugForDate(e.expense_date, anchorDay),
    };
  });
}
