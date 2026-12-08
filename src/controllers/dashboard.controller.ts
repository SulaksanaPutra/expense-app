import { z } from "zod";
import { mapBillingCycleToResource } from "@/controllers/billing-cycles.controller";
import {
  buildLedgerEnrichmentContext,
  computeLedgerAnalytics,
  mapExpenseToResource,
  type SsrGroupSummary,
} from "@/controllers/expenses.controller";
import { paginateItems } from "@/controllers/pagination";
import { mapSettlementToResource } from "@/controllers/settlements.controller";
import type {
  GetDashboardRequest,
  GetDashboardResponse,
} from "@/dto/dashboard";
import { ValidationError } from "@/lib/errors";
import { getDashboardSummary } from "@/services/dashboard.service";
import { listExpenses } from "@/services/expenses.service";

const DEFAULT_RECENT_EXPENSES_PAGE_SIZE = 5;

const getDashboardInputSchema = z
  .object({
    groupId: z.string().optional(),
    group: z.string().optional(),
    cycleSlug: z.string().optional(),
    cycle: z.string().optional(),
    category: z.string().optional(),
    cat: z.string().optional(),
    ownership: z.enum(["all", "paid-by-me", "split-with-me"]).optional(),
    status: z.enum(["all", "settled", "pending"]).optional(),
    searchQuery: z.string().optional(),
    q: z.string().optional(),
    sortBy: z
      .enum(["date-desc", "date-asc", "amount-desc", "amount-asc", "share-desc"])
      .optional(),
    sort: z
      .enum(["date-desc", "date-asc", "amount-desc", "amount-asc", "share-desc"])
      .optional(),
    page: z.coerce.number().int().positive().optional(),
    pageSize: z.coerce.number().int().positive().optional(),
  })
  .transform(
    (v): GetDashboardRequest => ({
      groupId: v.groupId ?? v.group,
      cycleSlug: v.cycleSlug ?? v.cycle,
      category: v.category ?? v.cat,
      ownership: v.ownership,
      status: v.status,
      searchQuery: v.searchQuery ?? v.q,
      sortBy: v.sortBy ?? v.sort,
      page: v.page,
      pageSize: v.pageSize,
    }),
  );

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

export interface DashboardPageViewData {
  response: GetDashboardResponse;
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  groups: SsrGroupSummary[];
}

export async function getDashboardController(
  rawInput: unknown = {},
): Promise<GetDashboardResponse> {
  const request = parseOrThrow(getDashboardInputSchema, rawInput);
  const summaryOutput = await getDashboardSummary(request);
  const { groupId, cycleSlug, totalExpenseCount } = summaryOutput;

  const [expensesOutput, context] = await Promise.all([
    listExpenses({
      groupId,
      cycleSlug,
      category: request.category,
      ownership: request.ownership,
      status: request.status,
      searchQuery: request.searchQuery,
      sortBy: request.sortBy,
    }),
    buildLedgerEnrichmentContext({
      groupId,
      cycleSlug,
    }),
  ]);

  const analytics = computeLedgerAnalytics({
    expenses: expensesOutput.expenses,
    context,
    activeGroupId: groupId,
    cycleSlug,
  });

  const expenseResources = expensesOutput.expenses.map((expense) =>
    mapExpenseToResource({ expense, context }),
  );
  const paginated = paginateItems(expenseResources, {
    page: request.page ?? 1,
    pageSize: request.pageSize ?? DEFAULT_RECENT_EXPENSES_PAGE_SIZE,
  });

  return {
    data: {
      summary: analytics.summary,
      categoryBreakdown: analytics.categoryBreakdown,
      peerBalances: analytics.peerBalances,
      simplifiedDebts: analytics.simplifiedDebts,
      recentExpenses: paginated.items,
      settlements: context.settlements.map(mapSettlementToResource),
      billingCycles: context.billingCycles.map(mapBillingCycleToResource),
    },
    meta: {
      groupId,
      cycleSlug,
      totalExpenseCount,
      pagination: paginated.pagination,
    },
  };
}

export async function loadDashboardPageController(
  rawInput: unknown = {},
): Promise<DashboardPageViewData> {
  const request = parseOrThrow(getDashboardInputSchema, rawInput);
  const response = await getDashboardController(request);

  const context = await buildLedgerEnrichmentContext({
    groupId: request.groupId ?? "all",
    cycleSlug: request.cycleSlug,
  });

  return {
    response,
    currentUserId: context.currentUserId,
    userBaseCurrency: context.userBaseCurrency,
    personalShareCapCents: context.personalShareCapCents,
    groups: context.ssrGroups,
  };
}
