import { z } from "zod";
import { paginateItems } from "@/controllers/pagination";
import { BillingCycleResource } from "@/dto/billing-cycles";
import {
  DashboardSummaryMeta,
  DashboardSummaryResource,
  type GetDashboardResponse,
} from "@/dto/dashboard";
import {
  CategoryBreakdownResource,
  ExpenseLockStatusResource,
  ExpenseMemberHandleResource,
  ExpenseResource,
  ExpenseSplitItemResource,
  ExpensesKpiSummaryResource,
  PeerBalanceResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import { SettlementResource } from "@/dto/settlements";
import { parseInput } from "@/lib/validation";
import { listBillingCycles } from "@/services/billing-cycles.service";
import { getDashboardSummary } from "@/services/dashboard.service";
import {
  computeMultiGroupDebtEdges,
  type DebtGroupContext,
} from "@/services/engines/debt-simplification";
import {
  computeExpensesKpiSummary,
  computePeerBalances,
  evaluateExpenseLockAndSettlement,
  type LedgerGroupInfo,
} from "@/services/engines/expense-ledger";
import { listExpenses } from "@/services/expenses.service";
import { listGroupMembers } from "@/services/group-members.service";
import { listGroups } from "@/services/groups.service";
import {
  getAuthenticatedMemberships,
  getAuthenticatedProfile,
  getAuthenticatedUserId,
} from "@/services/session.service";
import { listSettlements } from "@/services/settlements.service";
import type {
  BillingCycle,
  Expense,
  Group,
  GroupMember,
  GroupStatus,
  MemberRole,
  MemberStatus,
  Settlement,
  SplitMode,
  User,
} from "@/types";

const DEFAULT_RECENT_EXPENSES_PAGE_SIZE = 5;

export interface SsrGroupSummary {
  id: string;
  name: string;
  slug: string;
  status: GroupStatus;
  baseCurrency: string;
  defaultSplitMode: SplitMode;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay: number;
  autoSettleOnReset: boolean;
  currentUserRole: MemberRole | null;
  currentUserStatus: MemberStatus | null;
  members: Array<{
    userId: string;
    name: string;
    status: MemberStatus;
  }>;
}

export interface DashboardPageViewData {
  response: GetDashboardResponse;
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  groups: SsrGroupSummary[];
}

interface DashboardEnrichmentContext {
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  groupById: Map<string, Group>;
  memberNameById: Map<string, string>;
  settlements: Settlement[];
  billingCycles: BillingCycle[];
  ledgerGroups: LedgerGroupInfo[];
  debtGroups: DebtGroupContext[];
  ssrGroups: SsrGroupSummary[];
}

async function buildDashboardContext(params: {
  groupId?: string;
  cycleSlug?: string;
}): Promise<DashboardEnrichmentContext> {
  const [userId, profile, memberships, groupsOutput] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedProfile(),
    getAuthenticatedMemberships(),
    listGroups({ cycleSlug: params.cycleSlug, includeArchived: false }),
  ]);

  const currentUserId = userId ?? "";
  const typedProfile: User | null = profile;
  const userBaseCurrency =
    typedProfile?.display_currency || typedProfile?.base_currency || "USD";
  const personalShareCapCents =
    typedProfile?.personal_share_cap_cents ?? null;

  const membershipByGroupId = new Map<string, GroupMember>(
    memberships.map((m) => [m.group_id, m]),
  );

  const allGroups = groupsOutput.groups;
  const requestedGroupId = params.groupId?.trim();
  const groups =
    requestedGroupId && requestedGroupId !== "all"
      ? allGroups.filter((g) => g.id === requestedGroupId)
      : allGroups;

  const groupById = new Map<string, Group>(allGroups.map((g) => [g.id, g]));
  const memberNameById = new Map<string, string>();
  if (currentUserId && typedProfile?.full_name) {
    memberNameById.set(currentUserId, typedProfile.full_name);
  }

  const perGroupResults = await Promise.all(
    groups.map(async (group) => {
      const [membersRes, settlementsRes, cyclesRes] = await Promise.all([
        listGroupMembers(group.id),
        listSettlements({ groupId: group.id }),
        listBillingCycles({ groupId: group.id }),
      ]);
      return {
        group,
        members: membersRes.members,
        settlements: settlementsRes.settlements,
        billingCycles: cyclesRes.billingCycles,
      };
    }),
  );

  const settlements: Settlement[] = [];
  const billingCycles: BillingCycle[] = [];
  const ledgerGroups: LedgerGroupInfo[] = [];
  const debtGroups: DebtGroupContext[] = [];
  const ssrGroups: SsrGroupSummary[] = [];

  for (const entry of perGroupResults) {
    settlements.push(...entry.settlements);
    billingCycles.push(...entry.billingCycles);

    for (const member of entry.members) {
      if (!memberNameById.has(member.user_id)) {
        memberNameById.set(
          member.user_id,
          member.user_id === currentUserId
            ? (typedProfile?.full_name ?? "You")
            : "Member",
        );
      }
    }

    ledgerGroups.push({
      id: entry.group.id,
      name: entry.group.name,
      base_currency: entry.group.base_currency,
      operational_budget_cents: entry.group.operational_budget_cents,
      billing_cycle_anchor_day: entry.group.billing_cycle_anchor_day,
      cycle_reset_day: entry.group.cycle_reset_day,
      auto_settle_on_reset: entry.group.auto_settle_on_reset,
      members: entry.members.map((m) => ({
        user_id: m.user_id,
        status: m.status,
        name: memberNameById.get(m.user_id) ?? "Member",
      })),
    });

    debtGroups.push({
      id: entry.group.id,
      name: entry.group.name,
      base_currency: entry.group.base_currency,
      members: entry.members.map((m) => ({
        userId: m.user_id,
        name: memberNameById.get(m.user_id) ?? "Member",
      })),
    });

    const userMembership = membershipByGroupId.get(entry.group.id);
    ssrGroups.push({
      id: entry.group.id,
      name: entry.group.name,
      slug: entry.group.slug,
      status: entry.group.status,
      baseCurrency: entry.group.base_currency,
      defaultSplitMode: entry.group.default_split_mode,
      operationalBudgetCents: entry.group.operational_budget_cents,
      billingCycleAnchorDay: entry.group.billing_cycle_anchor_day,
      cycleResetDay: entry.group.cycle_reset_day,
      autoSettleOnReset: entry.group.auto_settle_on_reset,
      currentUserRole: userMembership?.role ?? null,
      currentUserStatus: userMembership?.status ?? null,
      members: entry.members.map((m) => ({
        userId: m.user_id,
        name: memberNameById.get(m.user_id) ?? "Member",
        status: m.status,
      })),
    });
  }

  return {
    currentUserId,
    userBaseCurrency,
    personalShareCapCents,
    groupById,
    memberNameById,
    settlements,
    billingCycles,
    ledgerGroups,
    debtGroups,
    ssrGroups,
  };
}

function enrichDashboardExpense(
  expense: Expense,
  context: DashboardEnrichmentContext,
): ExpenseResource {
  const group = context.groupById.get(expense.group_id);
  const lockEval = evaluateExpenseLockAndSettlement({
    expense,
    currentUserId: context.currentUserId,
    billingCycles: context.billingCycles,
    settlements: context.settlements,
  });

  const lockStatus = ExpenseLockStatusResource.from(lockEval);

  const baseResource = ExpenseResource.from({
    ...expense,
    receipt_url: expense.receipt_url ?? null,
    adjustment_for_expense_id: expense.adjustment_for_expense_id ?? null,
    is_locked: lockEval.isLocked,
    groupName: group?.name ?? "Group",
    groupBaseCurrency: group?.base_currency ?? expense.currency,
    groupBillingAnchorDay: group?.billing_cycle_anchor_day ?? 1,
    payerName:
      context.memberNameById.get(expense.paid_by) ??
      (expense.paid_by === context.currentUserId ? "You" : "Member"),
    isCycleClosed: lockEval.isCycleClosed,
    isSettledByWatermark: lockEval.isSettledByWatermark,
    isSettledForUser: lockEval.isSettledForUser,
  });

  return {
    ...baseResource,
    splitBreakdown: expense.split_breakdown.map((item) => ({
      ...ExpenseSplitItemResource.from(item),
      ...(item.percentage !== undefined ? { percentage: item.percentage } : {}),
      ...(item.shares !== undefined ? { shares: item.shares } : {}),
    })),
    lockStatus,
  };
}

export async function getDashboardController(
  rawInput: unknown = {},
): Promise<GetDashboardResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().optional(),
      cycleSlug: z.string().optional(),
      category: z.string().optional(),
      ownership: z.enum(["all", "paid-by-me", "split-with-me"]).optional(),
      status: z.enum(["all", "settled", "pending"]).optional(),
      searchQuery: z.string().optional(),
      sortBy: z
        .enum([
          "date-desc",
          "date-asc",
          "amount-desc",
          "amount-asc",
          "share-desc",
        ])
        .optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );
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
    buildDashboardContext({
      groupId,
      cycleSlug,
    }),
  ]);

  const kpi = computeExpensesKpiSummary({
    expenses: expensesOutput.expenses,
    groups: context.ledgerGroups,
    settlements: context.settlements,
    activeGroupId: groupId,
    cycleSlug,
    currentUserId: context.currentUserId,
    userBaseCurrency: context.userBaseCurrency,
    personalShareCapCents: context.personalShareCapCents,
  });

  const categoryBreakdown: CategoryBreakdownResource[] =
    kpi.categoryTotals.map((item) => ({
      ...CategoryBreakdownResource.from(item),
      sharePercent:
        kpi.totalGroupExpensesCents > 0
          ? Math.round((item.amountCents / kpi.totalGroupExpensesCents) * 1000) /
            10
          : 0,
    }));

  const summary = ExpensesKpiSummaryResource.from({
    ...kpi,
    categoryTotals: categoryBreakdown,
  });

  const peerBalances: PeerBalanceResource[] = computePeerBalances({
    groups: context.ledgerGroups,
    expenses: expensesOutput.expenses,
    settlements: context.settlements,
    activeGroupId: groupId,
    cycleSlug,
  }).map((b) => ({
    ...PeerBalanceResource.from(b),
    paidThisPeriodCents: b.paidThisPeriodCents,
    shareThisPeriodCents: b.shareThisPeriodCents,
  }));

  const simplifiedDebts: SimplifiedDebtResource[] = computeMultiGroupDebtEdges({
    groups: context.debtGroups,
    expenses: expensesOutput.expenses,
    settlements: context.settlements,
  }).map((edge) => ({
    ...SimplifiedDebtResource.from({
      groupId: edge.groupId,
      groupName: edge.groupName,
      currency: edge.currency,
      payerId: edge.payerId,
      payerName: edge.payerName,
      recipientId: edge.recipientId,
      recipientName: edge.recipientName,
      amountCents: edge.amountCents,
    }),
    ...(edge.recipientSettlementHandles
      ? {
          recipientSettlementHandles: ExpenseMemberHandleResource.fromMany(
            edge.recipientSettlementHandles.map((h) => ({
              id: h.id,
              user_id: edge.recipientId,
              provider: h.provider,
              handle: h.handle,
              display_note: h.display_note ?? null,
              is_default: h.is_default ?? false,
              created_at: "",
              updated_at: "",
            })),
          ),
        }
      : {}),
  }));

  const expenseResources = expensesOutput.expenses.map((expense) =>
    enrichDashboardExpense(expense, context),
  );
  const paginated = paginateItems(expenseResources, {
    page: request.page ?? 1,
    pageSize: request.pageSize ?? DEFAULT_RECENT_EXPENSES_PAGE_SIZE,
  });

  return {
    data: DashboardSummaryResource.from({
      summary,
      categoryBreakdown,
      peerBalances,
      simplifiedDebts,
      recentExpenses: paginated.items,
      settlements: SettlementResource.fromMany(context.settlements),
      billingCycles: BillingCycleResource.fromMany(context.billingCycles),
    }),
    meta: {
      ...DashboardSummaryMeta.from({
        groupId,
        cycleSlug,
        totalExpenseCount,
      }),
      pagination: paginated.pagination,
    },
  };
}

export async function loadDashboardPageController(
  rawInput: unknown = {},
): Promise<DashboardPageViewData> {
  const request = parseInput(
    z.object({
      groupId: z.string().optional(),
      cycleSlug: z.string().optional(),
      category: z.string().optional(),
      ownership: z.enum(["all", "paid-by-me", "split-with-me"]).optional(),
      status: z.enum(["all", "settled", "pending"]).optional(),
      searchQuery: z.string().optional(),
      sortBy: z
        .enum([
          "date-desc",
          "date-asc",
          "amount-desc",
          "amount-asc",
          "share-desc",
        ])
        .optional(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );
  const response = await getDashboardController(request);

  const context = await buildDashboardContext({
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
