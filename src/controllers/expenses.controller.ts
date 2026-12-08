import { paginateItems } from "@/controllers/pagination";
import type { ActionResult } from "@/dto/common";
import type {
  CategoryBreakdownResource,
  CreateExpenseRequest,
  CreateExpenseResponse,
  DeleteExpenseRequest,
  DeleteExpenseResponse,
  ExpenseLockStatusResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  ExpensesReportRequest,
  ExpensesReportResponse,
  ListExpensesRequest,
  ListExpensesResponse,
  PeerBalanceResource,
  SimplifiedDebtResource,
  UpdateExpenseRequest,
  UpdateExpenseResponse,
} from "@/dto/expenses";
import { listBillingCycles } from "@/services/billing-cycles.service";
import {
  computeMultiGroupDebtEdges,
  type DebtGroupContext,
  type SimplifiedDebtEdge,
} from "@/services/engines/debt-simplification";
import {
  computeExpensesKpiSummary,
  computePeerBalances,
  evaluateExpenseLockAndSettlement,
  type LedgerGroupInfo,
} from "@/services/engines/expense-ledger";
import {
  createExpense,
  deleteExpense,
  getExpensesReport,
  listExpenses,
  updateExpense,
} from "@/services/expenses.service";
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
import { parseCycleParam } from "@/utils/cycles";

const EXPENSE_REPORT_MAX_ROWS = 10_000;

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

export interface LedgerEnrichmentContext {
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  groups: Group[];
  groupById: Map<string, Group>;
  membersByGroupId: Map<string, GroupMember[]>;
  memberNameById: Map<string, string>;
  settlements: Settlement[];
  billingCycles: BillingCycle[];
  ledgerGroups: LedgerGroupInfo[];
  debtGroups: DebtGroupContext[];
  ssrGroups: SsrGroupSummary[];
}

export async function buildLedgerEnrichmentContext(params: {
  groupId?: string;
  cycleSlug?: string;
}): Promise<LedgerEnrichmentContext> {
  const [userId, profile, memberships, groupsResult] = await Promise.all([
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

  const allGroups = groupsResult.ok ? groupsResult.data.groups : [];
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
        members: membersRes.ok ? membersRes.data.members : [],
        settlements: settlementsRes.ok ? settlementsRes.data.settlements : [],
        billingCycles: cyclesRes.ok ? cyclesRes.data.billingCycles : [],
      };
    }),
  );

  const membersByGroupId = new Map<string, GroupMember[]>();
  const settlements: Settlement[] = [];
  const billingCycles: BillingCycle[] = [];
  const ledgerGroups: LedgerGroupInfo[] = [];
  const debtGroups: DebtGroupContext[] = [];
  const ssrGroups: SsrGroupSummary[] = [];

  for (const entry of perGroupResults) {
    membersByGroupId.set(entry.group.id, entry.members);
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
    groups,
    groupById,
    membersByGroupId,
    memberNameById,
    settlements,
    billingCycles,
    ledgerGroups,
    debtGroups,
    ssrGroups,
  };
}

export function mapExpenseToResource(params: {
  expense: Expense;
  context: LedgerEnrichmentContext;
}): ExpenseResource {
  const { expense, context } = params;
  const group = context.groupById.get(expense.group_id);
  const lockEval = evaluateExpenseLockAndSettlement({
    expense,
    currentUserId: context.currentUserId,
    billingCycles: context.billingCycles,
    settlements: context.settlements,
  });

  const lockStatus: ExpenseLockStatusResource = {
    isLocked: lockEval.isLocked,
    isCycleClosed: lockEval.isCycleClosed,
    isSettledByWatermark: lockEval.isSettledByWatermark,
    isSettledForUser: lockEval.isSettledForUser,
  };

  return {
    id: expense.id,
    groupId: expense.group_id,
    groupName: group?.name ?? "Group",
    groupBaseCurrency: group?.base_currency ?? expense.currency,
    groupBillingAnchorDay: group?.billing_cycle_anchor_day ?? 1,
    createdBy: expense.created_by,
    paidBy: expense.paid_by,
    payerName:
      context.memberNameById.get(expense.paid_by) ??
      (expense.paid_by === context.currentUserId ? "You" : "Member"),
    description: expense.description,
    category: expense.category,
    expenseDate: expense.expense_date,
    amountCents: expense.amount_cents,
    currency: expense.currency,
    splitMethod: expense.split_method,
    splitBreakdown: expense.split_breakdown.map((item) => ({
      userId: item.user_id,
      shareCents: item.share_cents,
      ...(item.percentage !== undefined ? { percentage: item.percentage } : {}),
      ...(item.shares !== undefined ? { shares: item.shares } : {}),
    })),
    receiptUrl: expense.receipt_url,
    adjustmentForExpenseId: expense.adjustment_for_expense_id,
    ...lockStatus,
    lockStatus,
  };
}

export function mapDebtEdgeToResource(
  edge: SimplifiedDebtEdge,
): SimplifiedDebtResource {
  return {
    groupId: edge.groupId,
    groupName: edge.groupName,
    currency: edge.currency,
    payerId: edge.payerId,
    payerName: edge.payerName,
    recipientId: edge.recipientId,
    recipientName: edge.recipientName,
    ...(edge.recipientSettlementHandles
      ? {
          recipientSettlementHandles: edge.recipientSettlementHandles.map(
            (handle) => ({
              id: handle.id,
              provider: handle.provider,
              handle: handle.handle,
              displayNote: handle.display_note,
              isDefault: handle.is_default,
            }),
          ),
        }
      : {}),
    amountCents: edge.amountCents,
  };
}

export function computeLedgerAnalytics(params: {
  expenses: readonly Expense[];
  context: LedgerEnrichmentContext;
  activeGroupId: string;
  cycleSlug: string;
}): {
  summary: ExpensesKpiSummaryResource;
  categoryBreakdown: CategoryBreakdownResource[];
  peerBalances: PeerBalanceResource[];
  simplifiedDebts: SimplifiedDebtResource[];
} {
  const { expenses, context, activeGroupId, cycleSlug } = params;
  const kpi = computeExpensesKpiSummary({
    expenses,
    groups: context.ledgerGroups,
    settlements: context.settlements,
    activeGroupId,
    cycleSlug,
    currentUserId: context.currentUserId,
    userBaseCurrency: context.userBaseCurrency,
    personalShareCapCents: context.personalShareCapCents,
  });

  const categoryBreakdown: CategoryBreakdownResource[] =
    kpi.categoryTotals.map((item) => ({
      category: item.category,
      amountCents: item.amountCents,
      count: item.count,
      sharePercent:
        kpi.totalGroupExpensesCents > 0
          ? Math.round((item.amountCents / kpi.totalGroupExpensesCents) * 1000) /
            10
          : 0,
    }));

  const summary: ExpensesKpiSummaryResource = {
    ...kpi,
    categoryTotals: categoryBreakdown,
  };

  const peerBalances: PeerBalanceResource[] = computePeerBalances({
    groups: context.ledgerGroups,
    expenses,
    settlements: context.settlements,
    activeGroupId,
    cycleSlug,
  });

  const simplifiedDebts: SimplifiedDebtResource[] = computeMultiGroupDebtEdges({
    groups: context.debtGroups,
    expenses,
    settlements: context.settlements,
  }).map(mapDebtEdgeToResource);

  return {
    summary,
    categoryBreakdown,
    peerBalances,
    simplifiedDebts,
  };
}

export async function listExpensesController(
  request: ListExpensesRequest = {},
): Promise<ActionResult<ListExpensesResponse>> {
  const result = await listExpenses(request);
  if (!result.ok) {
    return result;
  }

  const activeGroupId = request.groupId?.trim() || "all";
  const cycleSlug = parseCycleParam(request.cycleSlug);
  const context = await buildLedgerEnrichmentContext({
    groupId: activeGroupId,
    cycleSlug,
  });

  const analytics = computeLedgerAnalytics({
    expenses: result.data.expenses,
    context,
    activeGroupId,
    cycleSlug,
  });

  const resources = result.data.expenses.map((expense) =>
    mapExpenseToResource({ expense, context }),
  );
  const paginated = paginateItems(resources, request);

  return {
    ok: true,
    data: {
      data: paginated.items,
      meta: {
        summary: analytics.summary,
        categoryBreakdown: analytics.categoryBreakdown,
        peerBalances: analytics.peerBalances,
        simplifiedDebts: analytics.simplifiedDebts,
        pagination: paginated.pagination,
      },
    },
  };
}

export async function getExpensesReportController(
  request: ExpensesReportRequest = {},
): Promise<ActionResult<ExpensesReportResponse>> {
  const result = await getExpensesReport(request);
  if (!result.ok) {
    return result;
  }

  const context = await buildLedgerEnrichmentContext({
    groupId: request.groupId,
    cycleSlug: result.data.cycleSlug,
  });

  const expenses = result.data.expenses.map((expense) =>
    mapExpenseToResource({ expense, context }),
  );

  return {
    ok: true,
    data: {
      data: {
        scopeLabel: result.data.scopeLabel,
        cycleSlug: result.data.cycleSlug,
        expenses,
      },
      meta: {
        truncated: result.data.truncated,
        totalCount: result.data.totalCount,
        limit: EXPENSE_REPORT_MAX_ROWS,
      },
    },
  };
}

export async function createExpenseController(
  request: CreateExpenseRequest,
): Promise<ActionResult<CreateExpenseResponse>> {
  const result = await createExpense(request);
  if (!result.ok) {
    return result;
  }

  const context = await buildLedgerEnrichmentContext({
    groupId: request.groupId,
  });
  const resource = mapExpenseToResource({
    expense: result.data.expense,
    context,
  });

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function updateExpenseController(
  request: UpdateExpenseRequest,
): Promise<ActionResult<UpdateExpenseResponse>> {
  const result = await updateExpense(request);
  if (!result.ok) {
    return result;
  }

  const context = await buildLedgerEnrichmentContext({
    groupId: request.groupId,
  });
  const resource = mapExpenseToResource({
    expense: result.data.expense,
    context,
  });

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function deleteExpenseController(
  request: DeleteExpenseRequest,
): Promise<ActionResult<DeleteExpenseResponse>> {
  const result = await deleteExpense(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: result.data,
    },
  };
}
