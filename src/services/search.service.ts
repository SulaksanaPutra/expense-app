import type {
  SearchExpenseMatchOutput,
  SearchGroupMatchOutput,
} from "@/dto/search";
import type { Expense, Group } from "@/types";

function sanitizeQuery(raw?: string): { rawQuery: string; cleaned: string } {
  const rawQuery = (raw ?? "").slice(0, 100);
  const cleaned = rawQuery.replace(/[%_\\,()"]/g, " ").trim();
  return { rawQuery, cleaned };
}

function computeCycleSlugForDate(
  expenseDate: string,
  anchorDay: number,
): string {
  const parsed = new Date(expenseDate);
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 7);
  }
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
  return `${y}-${m}`;
}

function filterGroups(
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

function buildExpenseMatches(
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

export const searchService = {
  sanitizeQuery,
  filterGroups,
  buildExpenseMatches,
};
