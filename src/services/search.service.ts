import type {
  SearchExpenseMatchOutput,
  SearchGroupMatchOutput,
  SearchOutput,
} from "@/dto/search";
import { sessionService } from "@/services/session.service";
import {
  COMMON_CHAR,
  COMMON_DEFAULT,
  EXPENSE_TABLE,
  GROUP_STATUS,
} from "@/types";

async function search(
  activeGroupIds: string[],
  rawQueryInput: string,
): Promise<SearchOutput> {
  const supabase = await sessionService.getClient();
  const rawQuery = rawQueryInput.slice(0, 100);
  const cleaned = rawQuery.replace(/[%_\\,()"]/g, COMMON_CHAR.SPACE).trim();
  const uniqueGroupIds = Array.from(new Set(activeGroupIds.filter(Boolean)));

  const groups =
    uniqueGroupIds.length > 0
      ? await supabase
          .from("groups")
          .select("*")
          .in("id", uniqueGroupIds)
          .order("created_at", { ascending: true })
      : [];

  const activeGroups = groups.filter(
    (g) => g.status !== GROUP_STATUS.ARCHIVED,
  );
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

  const shouldQueryExpenses =
    activeGroups.length > 0 &&
    !(rawQuery.trim().length > 0 && cleaned.length === 0);

  let expensesQuery = supabase
    .from(EXPENSE_TABLE.EXPENSES)
    .select("*")
    .is("deleted_at", null)
    .order("expense_date", { ascending: false });

  if (cleaned) {
    expensesQuery = expensesQuery.ilike("description", `%${cleaned}%`);
  }

  const expenses = shouldQueryExpenses ? await expensesQuery.range(0, 49) : [];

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
      const m = String(effectiveDate.getUTCMonth() + 1).padStart(
        2,
        COMMON_CHAR.ZERO,
      );
      cycleSlug = `${y}-${m}`;
    }

    return {
      id: e.id,
      groupId: e.group_id,
      groupName: group?.name ?? COMMON_DEFAULT.GROUP_NAME,
      description: e.description,
      category: e.category,
      amountCents: Number(e.amount_cents),
      currency: e.currency,
      expenseDate: e.expense_date,
      cycleSlug,
    };
  });

  return {
    groups: matchingGroups,
    expenses: expenseMatches,
  };
}

export const searchService = {
  search,
};
