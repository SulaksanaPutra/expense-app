import type { ActionResult } from "@/dto/common";
import type { SearchRequest } from "@/dto/search";
import { checkRateLimit } from "@/lib/security/rate-limit";
import type { GroupStatus } from "@/types";
import {
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "./session.service";

export interface SearchGroupMatchOutput {
  id: string;
  name: string;
  slug: string;
  baseCurrency: string;
  status: GroupStatus;
}

export interface SearchExpenseMatchOutput {
  id: string;
  groupId: string;
  groupName: string;
  description: string;
  category: string;
  amountCents: number;
  currency: string;
  expenseDate: string;
  cycleSlug: string;
}

export interface SearchOutput {
  groups: SearchGroupMatchOutput[];
  expenses: SearchExpenseMatchOutput[];
}

function sanitizeIlikePattern(raw: string): string {
  return raw.replace(/[%_\\,()"]/g, " ").trim();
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

export async function searchWorkspace(
  request: SearchRequest = {},
): Promise<ActionResult<SearchOutput>> {
  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SERVICE_UNAVAILABLE",
      error: "Supabase environment is not configured.",
    };
  }

  const userId = await getAuthenticatedUserId();
  if (!userId) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      error: "Authentication required.",
    };
  }

  const rl = await checkRateLimit({
    key: `search:${userId}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Too many search requests. Please try again shortly.",
      details: { retryAfterSeconds: rl.retryAfterSeconds },
    };
  }

  const rawQuery = (request.q ?? "").slice(0, 100);
  const cleaned = sanitizeIlikePattern(rawQuery);

  const { data: groupRows, error: groupsError } = await supabase
    .from("groups")
    .select("id, name, slug, base_currency, status, billing_cycle_anchor_day")
    .neq("status", "ARCHIVED")
    .order("created_at", { ascending: true });

  if (groupsError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupsError.message || "Failed to search groups.",
    };
  }

  const allGroups = groupRows ?? [];
  const groupMap = new Map(allGroups.map((g) => [g.id, g]));
  const lowerQ = rawQuery.trim().toLowerCase();

  const matchingGroups: SearchGroupMatchOutput[] = allGroups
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

  if (
    allGroups.length === 0 ||
    (rawQuery.trim().length > 0 && cleaned.length === 0)
  ) {
    return {
      ok: true,
      data: {
        groups: matchingGroups,
        expenses: [],
      },
    };
  }

  const groupIds = allGroups.map((g) => g.id);
  let expenseQuery = supabase
    .from("expenses")
    .select(
      "id, group_id, description, category, amount_cents, currency, expense_date",
    )
    .in("group_id", groupIds)
    .is("deleted_at", null)
    .order("expense_date", { ascending: false })
    .limit(8);

  if (cleaned) {
    expenseQuery = expenseQuery.or(
      `description.ilike.%${cleaned}%,category.ilike.%${cleaned}%`,
    );
  }

  const { data: expenseRows, error: expensesError } = await expenseQuery;
  if (expensesError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: expensesError.message || "Failed to search expenses.",
    };
  }

  const matchingExpenses: SearchExpenseMatchOutput[] = (expenseRows ?? []).map(
    (e) => {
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
    },
  );

  return {
    ok: true,
    data: {
      groups: matchingGroups,
      expenses: matchingExpenses,
    },
  };
}
