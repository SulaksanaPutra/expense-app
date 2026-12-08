import { z } from "zod";
import { paginateItems } from "@/controllers/pagination";
import {
  CategoryBreakdownResource,
  ExpenseLockStatusResource,
  ExpenseMemberHandleResource,
  ExpenseResource,
  ExpenseSplitItemResource,
  ExpensesKpiSummaryResource,
  ExpensesReportResource,
  PeerBalanceResource,
  SimplifiedDebtResource,
  type CreateExpenseResponse,
  type DeleteExpenseResponse,
  type ExpensesReportResponse,
  type ListExpensesResponse,
  type UpdateExpenseResponse,
} from "@/dto/expenses";
import { parseInput } from "@/lib/validation";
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
  Settlement,
  User,
} from "@/types";
import { parseCycleParam } from "@/utils/cycles";

const EXPENSE_REPORT_MAX_ROWS = 10_000;

interface LedgerEnrichmentContext {
  currentUserId: string;
  userBaseCurrency: string;
  personalShareCapCents: number | null;
  groups: Group[];
  groupById: Map<string, Group>;
  memberNameById: Map<string, string>;
  settlements: Settlement[];
  billingCycles: BillingCycle[];
  ledgerGroups: LedgerGroupInfo[];
  debtGroups: DebtGroupContext[];
}

async function buildEnrichmentContext(params: {
  groupId?: string;
  cycleSlug?: string;
}): Promise<LedgerEnrichmentContext> {
  const [userId, profile, , groupsOutput] = await Promise.all([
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

  for (const entry of perGroupResults) {
    settlements.push(...entry.settlements);
    billingCycles.push(...entry.billingCycles);

    for (const member of entry.members as GroupMember[]) {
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
  }

  return {
    currentUserId,
    userBaseCurrency,
    personalShareCapCents,
    groups,
    groupById,
    memberNameById,
    settlements,
    billingCycles,
    ledgerGroups,
    debtGroups,
  };
}

function enrichExpenseItem(
  expense: Expense,
  context: LedgerEnrichmentContext,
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

function enrichSimplifiedDebt(edge: SimplifiedDebtEdge): SimplifiedDebtResource {
  return {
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
  };
}

function computeAnalytics(params: {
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
    expenses,
    settlements: context.settlements,
    activeGroupId,
    cycleSlug,
  }).map((b) => ({
    ...PeerBalanceResource.from(b),
    paidThisPeriodCents: b.paidThisPeriodCents,
    shareThisPeriodCents: b.shareThisPeriodCents,
  }));

  const simplifiedDebts: SimplifiedDebtResource[] = computeMultiGroupDebtEdges({
    groups: context.debtGroups,
    expenses,
    settlements: context.settlements,
  }).map(enrichSimplifiedDebt);

  return {
    summary,
    categoryBreakdown,
    peerBalances,
    simplifiedDebts,
  };
}

export async function listExpensesController(
  rawInput: unknown = {},
): Promise<ListExpensesResponse> {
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
  const output = await listExpenses(request);

  const activeGroupId = request.groupId?.trim() || "all";
  const cycleSlug = parseCycleParam(request.cycleSlug);
  const context = await buildEnrichmentContext({
    groupId: activeGroupId,
    cycleSlug,
  });

  const analytics = computeAnalytics({
    expenses: output.expenses,
    context,
    activeGroupId,
    cycleSlug,
  });

  const resources = output.expenses.map((expense) =>
    enrichExpenseItem(expense, context),
  );
  const paginated = paginateItems(resources, request);

  return {
    data: paginated.items,
    meta: {
      summary: analytics.summary,
      categoryBreakdown: analytics.categoryBreakdown,
      peerBalances: analytics.peerBalances,
      simplifiedDebts: analytics.simplifiedDebts,
      pagination: paginated.pagination,
    },
  };
}

export async function getExpensesReportController(
  rawInput: unknown = {},
): Promise<ExpensesReportResponse> {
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
    }),
    rawInput,
  );
  const output = await getExpensesReport(request);

  const context = await buildEnrichmentContext({
    groupId: request.groupId,
    cycleSlug: output.cycleSlug,
  });

  const expenses = output.expenses.map((expense) =>
    enrichExpenseItem(expense, context),
  );

  return {
    data: ExpensesReportResource.from({
      scopeLabel: output.scopeLabel,
      cycleSlug: output.cycleSlug,
      expenses,
    }),
    meta: {
      truncated: output.truncated,
      totalCount: output.totalCount,
      limit: EXPENSE_REPORT_MAX_ROWS,
    },
  };
}

export async function createExpenseController(
  rawInput: unknown,
): Promise<CreateExpenseResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      paidBy: z.string().min(1).optional(),
      description: z.string().min(1),
      category: z.string().min(1),
      amountCents: z.number().int(),
      expenseDate: z.string().optional(),
      splitMethod: z
        .enum(["EQUAL", "PERCENTAGE", "EXACT", "SHARES"])
        .optional(),
      splitBreakdown: z
        .array(
          z.object({
            userId: z.string().min(1),
            shareCents: z.number().int(),
            percentage: z.number().optional(),
            shares: z.number().optional(),
          }),
        )
        .optional(),
      receiptUrl: z.string().nullable().optional(),
      adjustmentForExpenseId: z.string().nullable().optional(),
    }),
    rawInput,
  );
  const output = await createExpense(request);

  const context = await buildEnrichmentContext({
    groupId: request.groupId,
  });

  return {
    data: enrichExpenseItem(output.expense, context),
  };
}

export async function updateExpenseController(
  rawInput: unknown,
): Promise<UpdateExpenseResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      expenseId: z.string().min(1),
      paidBy: z.string().min(1).optional(),
      description: z.string().min(1).optional(),
      category: z.string().min(1).optional(),
      amountCents: z.number().int().optional(),
      expenseDate: z.string().optional(),
      splitMethod: z
        .enum(["EQUAL", "PERCENTAGE", "EXACT", "SHARES"])
        .optional(),
      splitBreakdown: z
        .array(
          z.object({
            userId: z.string().min(1),
            shareCents: z.number().int(),
            percentage: z.number().optional(),
            shares: z.number().optional(),
          }),
        )
        .optional(),
      receiptUrl: z.string().nullable().optional(),
    }),
    rawInput,
  );
  const output = await updateExpense(request);

  const context = await buildEnrichmentContext({
    groupId: request.groupId,
  });

  return {
    data: enrichExpenseItem(output.expense, context),
  };
}

export async function deleteExpenseController(
  rawInput: unknown,
): Promise<DeleteExpenseResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().min(1),
      expenseId: z.string().min(1),
    }),
    rawInput,
  );
  const output = await deleteExpense(request);

  return {
    data: output,
  };
}
