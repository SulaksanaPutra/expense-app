import { mapBillingCycleToResource } from "@/controllers/billing-cycles.controller";
import {
  buildLedgerEnrichmentContext,
  computeLedgerAnalytics,
  mapExpenseToResource,
  type SsrGroupSummary,
} from "@/controllers/expenses.controller";
import { paginateItems } from "@/controllers/pagination";
import { mapSettlementToResource } from "@/controllers/settlements.controller";
import type { ActionResult } from "@/dto/common";
import type {
  GetDashboardRequest,
  GetDashboardResponse,
} from "@/dto/dashboard";
import { getDashboardSummary } from "@/services/dashboard.service";
import { listExpenses } from "@/services/expenses.service";

const DEFAULT_RECENT_EXPENSES_PAGE_SIZE = 5;

export interface DashboardPageViewData {
  response: GetDashboardResponse;
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  groups: SsrGroupSummary[];
}

export async function getDashboardController(
  request: GetDashboardRequest = {},
): Promise<ActionResult<GetDashboardResponse>> {
  const summaryResult = await getDashboardSummary(request);
  if (!summaryResult.ok) {
    return summaryResult;
  }

  const { groupId, cycleSlug, totalExpenseCount } = summaryResult.data;

  const [expensesResult, context] = await Promise.all([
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

  if (!expensesResult.ok) {
    return expensesResult;
  }

  const analytics = computeLedgerAnalytics({
    expenses: expensesResult.data.expenses,
    context,
    activeGroupId: groupId,
    cycleSlug,
  });

  const expenseResources = expensesResult.data.expenses.map((expense) =>
    mapExpenseToResource({ expense, context }),
  );
  const paginated = paginateItems(expenseResources, {
    page: request.page ?? 1,
    pageSize: request.pageSize ?? DEFAULT_RECENT_EXPENSES_PAGE_SIZE,
  });

  return {
    ok: true,
    data: {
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
    },
  };
}

export async function loadDashboardPageController(
  request: GetDashboardRequest = {},
): Promise<ActionResult<DashboardPageViewData>> {
  const dashboardResult = await getDashboardController(request);
  if (!dashboardResult.ok) {
    return dashboardResult;
  }

  const context = await buildLedgerEnrichmentContext({
    groupId: request.groupId ?? "all",
    cycleSlug: request.cycleSlug,
  });

  return {
    ok: true,
    data: {
      response: dashboardResult.data,
      currentUserId: context.currentUserId,
      userBaseCurrency: context.userBaseCurrency,
      personalShareCapCents: context.personalShareCapCents,
      groups: context.ssrGroups,
    },
  };
}
