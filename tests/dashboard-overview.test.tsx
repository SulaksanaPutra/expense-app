// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refreshMock = vi.fn();
const replaceMock = vi.fn();
const pushMock = vi.fn();
let mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
    replace: replaceMock,
    push: pushMock,
    prefetch: vi.fn(),
  }),
  usePathname: () => "/dashboard",
  useSearchParams: () => mockSearchParams,
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { DashboardClient } from "@/app/(app)/dashboard/components/DashboardClient";
import type { LedgerGroupSummary } from "@/app/(app)/dashboard/components/useDashboardLedger";
import { AppShell, type ShellGroupSummary } from "@/components/shell";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type {
  CategoryBreakdownResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import type { SettlementResource } from "@/dto/settlements";
import {
  computeExpensesKpiSummary,
  computeMultiGroupDebtEdges,
  computePeerBalances,
  isExpenseInCycleWindow,
  type DebtGroupContext,
  type LedgerGroupInfo,
} from "@/services/engines/expense-ledger";
import type { Expense, Settlement } from "@/types";

const SHELL_GROUPS: ShellGroupSummary[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    activeSplitCount: 3,
    members: [
      { id: "u-alex", name: "Alex Rivera" },
      { id: "u-elena", name: "Elena Rostova" },
      { id: "u-marcus", name: "Marcus Vance" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski",
    groupType: "TRIP",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    activeSplitCount: 1,
    members: [
      { id: "u-alex", name: "Alex Rivera" },
      { id: "u-elena", name: "Elena Rostova" },
    ],
  },
];

const INITIAL_GROUPS: LedgerGroupSummary[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    operationalBudgetCents: 300000, // $3,000.00
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u-alex", name: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", name: "Elena Rostova", status: "ACTIVE" },
      { userId: "u-marcus", name: "Marcus Vance", status: "ACTIVE" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    operationalBudgetCents: 100000, // $1,000.00
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u-alex", name: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", name: "Elena Rostova", status: "ACTIVE" },
    ],
  },
];

const EXPENSES: ExpenseResource[] = [
  {
    id: "exp-oct-1",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-alex",
    paidBy: "u-alex",
    payerName: "Alex Rivera",
    description: "October ConEd Power",
    category: "Utilities",
    expenseDate: "2026-10-14T15:00:00.000Z",
    amountCents: 12000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 4000 },
      { userId: "u-elena", shareCents: 4000 },
      { userId: "u-marcus", shareCents: 4000 },
    ],
    receiptUrl: null,
    adjustmentForExpenseId: null,
    isLocked: true,
    isCycleClosed: true,
    isSettledByWatermark: false,
    isSettledForUser: true,
  },
  {
    id: "exp-oct-2",
    groupId: "grp-tahoe",
    groupName: "Tahoe Ski Trip",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-elena",
    paidBy: "u-elena",
    payerName: "Elena Rostova",
    description: "October Rental Car",
    category: "Transit & Travel",
    expenseDate: "2026-10-20T18:30:00.000Z",
    amountCents: 6000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 3000 },
      { userId: "u-elena", shareCents: 3000 },
    ],
    receiptUrl: null,
    adjustmentForExpenseId: null,
    isLocked: true,
    isCycleClosed: true,
    isSettledByWatermark: false,
    isSettledForUser: true,
  },
  {
    id: "exp-nov-1",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-marcus",
    paidBy: "u-marcus",
    payerName: "Marcus Vance",
    description: "November Trader Joe's",
    category: "Groceries & Food",
    expenseDate: "2026-11-05T14:00:00.000Z",
    amountCents: 9000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 3000 },
      { userId: "u-elena", shareCents: 3000 },
      { userId: "u-marcus", shareCents: 3000 },
    ],
    receiptUrl: null,
    adjustmentForExpenseId: null,
    isLocked: false,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  },
  {
    id: "exp-nov-2",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-alex",
    paidBy: "u-alex",
    payerName: "Alex Rivera",
    description: "November House Pizza",
    category: "Dining Out",
    expenseDate: "2026-11-11T20:00:00.000Z",
    amountCents: 6000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 2000 },
      { userId: "u-elena", shareCents: 2000 },
      { userId: "u-marcus", shareCents: 2000 },
    ],
    receiptUrl: null,
    adjustmentForExpenseId: null,
    isLocked: false,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  },
  {
    id: "exp-nov-3",
    groupId: "grp-tahoe",
    groupName: "Tahoe Ski Trip",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-elena",
    paidBy: "u-elena",
    payerName: "Elena Rostova",
    description: "November Gondola Tickets",
    category: "Entertainment",
    expenseDate: "2026-11-16T10:00:00.000Z",
    amountCents: 4000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 2000 },
      { userId: "u-elena", shareCents: 2000 },
    ],
    receiptUrl: null,
    adjustmentForExpenseId: null,
    isLocked: false,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  },
];

const BILLING_CYCLES: BillingCycleResource[] = [
  {
    id: "bc-apt-oct",
    groupId: "grp-apt4b",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    status: "CLOSED",
  },
  {
    id: "bc-tahoe-oct",
    groupId: "grp-tahoe",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    status: "CLOSED",
  },
];

const SETTLEMENTS: SettlementResource[] = [];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");
  refreshMock.mockReset();
  replaceMock.mockReset();
  pushMock.mockReset();
});

function toEngineExpenses(expenses: ExpenseResource[]): Expense[] {
  return expenses.map((e) => ({
    id: e.id,
    group_id: e.groupId,
    created_by: e.createdBy,
    paid_by: e.paidBy,
    description: e.description,
    category: e.category,
    expense_date: e.expenseDate,
    amount_cents: e.amountCents,
    currency: e.currency,
    split_method: e.splitMethod,
    split_breakdown: e.splitBreakdown.map((s) => ({
      user_id: s.userId,
      share_cents: s.shareCents,
      ...(s.percentage !== undefined ? { percentage: s.percentage } : {}),
      ...(s.shares !== undefined ? { shares: s.shares } : {}),
    })),
    receipt_url: e.receiptUrl,
    adjustment_for_expense_id: e.adjustmentForExpenseId,
    is_locked: e.isLocked,
    created_at: e.expenseDate,
    updated_at: e.expenseDate,
    deleted_at: null,
  }));
}

function toEngineSettlements(settlements: SettlementResource[]): Settlement[] {
  return settlements.map((s) => ({
    id: s.id,
    group_id: s.groupId,
    payer_id: s.payerId,
    recipient_id: s.recipientId,
    amount_cents: s.amountCents,
    currency: s.currency,
    payment_rail: s.paymentRail ?? "VENMO",
    settlement_handle_id: s.settlementHandleId ?? null,
    status: s.status,
    confirmed_by: s.confirmedBy ?? null,
    confirmed_at: s.confirmedAt ?? null,
    settled_at: s.settledAt,
  }));
}

function toLedgerGroupInfo(groups: LedgerGroupSummary[]): LedgerGroupInfo[] {
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    base_currency: g.baseCurrency,
    operational_budget_cents: g.operationalBudgetCents,
    billing_cycle_anchor_day: g.billingCycleAnchorDay,
    cycle_reset_day: g.cycleResetDay ?? 1,
    auto_settle_on_reset: g.autoSettleOnReset ?? false,
    members: g.members.map((m) => ({
      user_id: m.userId,
      status: m.status,
      name: m.name,
    })),
  }));
}

function toDebtGroupContext(groups: LedgerGroupSummary[]): DebtGroupContext[] {
  return groups.map((g) => ({
    id: g.id,
    name: g.name,
    base_currency: g.baseCurrency,
    members: g.members.map((m) => ({
      userId: m.userId,
      name: m.name,
    })),
  }));
}

function buildDashboardPayload(params: {
  expenses: ExpenseResource[];
  groups: LedgerGroupSummary[];
  settlements?: SettlementResource[];
  billingCycles?: BillingCycleResource[];
  activeGroupId: string;
  cycleSlug: string;
  userBaseCurrency?: string;
}) {
  const {
    expenses,
    groups,
    settlements = [],
    billingCycles = [],
    activeGroupId,
    cycleSlug,
    userBaseCurrency = "USD",
  } = params;
  const scopedGroups =
    activeGroupId === "all"
      ? groups
      : groups.filter((g) => g.id === activeGroupId);
  const scopedGroupIds = new Set(scopedGroups.map((g) => g.id));
  const cycleExpenses = expenses.filter(
    (e) =>
      scopedGroupIds.has(e.groupId) &&
      isExpenseInCycleWindow(e.expenseDate, cycleSlug, e.groupBillingAnchorDay),
  );
  const engineExpenses = toEngineExpenses(expenses);
  const engineSettlements = toEngineSettlements(settlements);
  const ledgerGroups = toLedgerGroupInfo(groups);

  const kpi = computeExpensesKpiSummary({
    expenses: engineExpenses,
    groups: ledgerGroups,
    settlements: engineSettlements,
    activeGroupId,
    cycleSlug,
    currentUserId: "u-alex",
    userBaseCurrency,
    personalShareCapCents: null,
    fxRates: undefined,
  });
  const summary: ExpensesKpiSummaryResource = { ...kpi };
  const categoryBreakdown: CategoryBreakdownResource[] = kpi.categoryTotals.map(
    (c) => ({
      category: c.category,
      amountCents: c.amountCents,
      count: c.count,
      sharePercent:
        kpi.totalGroupExpensesCents > 0
          ? Math.round((c.amountCents / kpi.totalGroupExpensesCents) * 1000) /
            10
          : 0,
    }),
  );
  const simplifiedDebts: SimplifiedDebtResource[] = computeMultiGroupDebtEdges({
    groups: toDebtGroupContext(scopedGroups),
    expenses: engineExpenses,
    settlements: engineSettlements,
  }).map((edge) => ({
    groupId: edge.groupId,
    groupName: edge.groupName,
    currency: edge.currency,
    payerId: edge.payerId,
    payerName: edge.payerName,
    recipientId: edge.recipientId,
    recipientName: edge.recipientName,
    amountCents: edge.amountCents,
  }));
  return {
    initialCycleExpenses: cycleExpenses,
    initialSummary: summary,
    initialSimplifiedDebts: simplifiedDebts,
    apiResponse: {
      data: {
        summary,
        categoryBreakdown,
        peerBalances: computePeerBalances({
          groups: ledgerGroups,
          expenses: engineExpenses,
          settlements: engineSettlements,
          activeGroupId,
          cycleSlug,
        }),
        simplifiedDebts,
        recentExpenses: cycleExpenses,
        settlements,
        billingCycles,
      },
      meta: {
        groupId: activeGroupId,
        cycleSlug,
        totalExpenseCount: cycleExpenses.length,
      },
    },
  };
}

function mockDashboardFetch(params: {
  expenses: ExpenseResource[];
  groups: LedgerGroupSummary[];
  settlements?: SettlementResource[];
  billingCycles?: BillingCycleResource[];
  userBaseCurrency?: string;
}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("/api/realtime/events")) {
      return new Response(
        JSON.stringify({ events: [], serverTime: "2026-11-16T12:00:00.000Z" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.startsWith("/api/dashboard")) {
      const qs = new URL(url, "http://localhost").searchParams;
      const groupId = qs.get("groupId") || qs.get("group") || "all";
      const cycleSlug = qs.get("cycleSlug") || qs.get("cycle") || "2026-11";
      const built = buildDashboardPayload({
        ...params,
        activeGroupId: groupId,
        cycleSlug,
      });
      return new Response(JSON.stringify(built.apiResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (url.startsWith("/api/fx")) {
      return new Response(JSON.stringify({ data: { rate: 1.085 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
}

describe("Issue #84 — Dashboard overview: cycle-scoped spend vs cumulative balances", () => {
  it("updates Total Spent, Category Breakdown, Recent Shared Transactions & Closed Period badge on ?cycle= switch while Peer Balances remain cumulative", async () => {
    const user = userEvent.setup();
    mockDashboardFetch({
      expenses: EXPENSES,
      groups: INITIAL_GROUPS,
      settlements: SETTLEMENTS,
      billingCycles: BILLING_CYCLES,
    });
    const init = buildDashboardPayload({
      expenses: EXPENSES,
      groups: INITIAL_GROUPS,
      settlements: SETTLEMENTS,
      billingCycles: BILLING_CYCLES,
      activeGroupId: "all",
      cycleSlug: "2026-11",
    });

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={init.initialCycleExpenses}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={INITIAL_GROUPS}
          initialSettlements={SETTLEMENTS}
          initialBillingCycles={BILLING_CYCLES}
          initialSummary={init.initialSummary}
          initialSimplifiedDebts={init.initialSimplifiedDebts}
        />
      </AppShell>,
    );

    // 1. Open cycle (2026-11) in All Groups mode
    expect(screen.queryByTestId("settled-closed-period-badge")).not.toBeInTheDocument();

    // Header omits group-filter dropdown, LiveSyncPill, and Simplify switch
    expect(screen.queryByLabelText("Filter dashboard by group")).not.toBeInTheDocument();
    expect(screen.queryByRole("switch", { name: /Simplify/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Live Sync/i)).not.toBeInTheDocument();

    const totalCard = screen.getByTestId("kpi-total-spent");
    expect(totalCard).toHaveTextContent("TOTAL SPENT (NOV 2026)");
    expect(totalCard).toHaveTextContent("$190.00"); // 90 + 60 + 40
    expect(totalCard).toHaveTextContent("+5.6% vs Oct 2026");
    expect(totalCard).toHaveTextContent("3 expenses");
    expect(totalCard).toHaveTextContent("Your share");
    expect(totalCard).toHaveTextContent("$70.00");
    expect(totalCard).toHaveTextContent("BUDGET UTILIZATION: 4.8%");

    // All Groups combined operational budget ($3,000 + $1,000 = $4,000)
    const catCard = screen.getByTestId("category-breakdown-card");
    expect(catCard).toHaveTextContent("$190.00 spent of $4,000.00 Nov 2026 target (4.8%)");
    expect(screen.getByTestId("category-cycle-pill")).toHaveTextContent("Cycle: Nov 1-30");
    expect(catCard).toHaveTextContent("Groceries & Food");
    expect(catCard).toHaveTextContent("Dining Out");
    expect(catCard).toHaveTextContent("Entertainment");
    expect(catCard).not.toHaveTextContent("Utilities");

    // Cumulative balances (never netted across groups): +$90.00 owed, -$50.00 owe, +$40.00 net
    const netCard = screen.getByTestId("kpi-net-settlement-balance");
    expect(netCard).toHaveTextContent("NET SETTLEMENT BALANCE");
    expect(netCard).toHaveTextContent("+$40.00");
    expect(netCard).toHaveTextContent("You are owed $90.00 · You owe $50.00");
    expect(netCard).toHaveTextContent("All settlements verified across 2 groups");

    const oweCard = screen.getByTestId("kpi-you-owe");
    expect(oweCard).toHaveTextContent("$50.00");
    expect(oweCard).not.toHaveTextContent("-$50.00");
    expect(oweCard).toHaveTextContent("1 pending balance · 1 peer");
    expect(oweCard).toHaveTextContent("Next auto-reconciliation:");

    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "+$40.00 in your favor",
    );

    // Peer Balances shows per-group cards without cross-group netting
    const aptGroupBox = screen.getByTestId("peer-balance-group-grp-apt4b");
    const tahoeGroupBox = screen.getByTestId("peer-balance-group-grp-tahoe");
    expect(
      within(aptGroupBox).getByTestId("peer-balance-amount-u-elena-u-alex"),
    ).toHaveTextContent("+$90.00");
    expect(
      within(tahoeGroupBox).getByTestId("peer-balance-amount-u-alex-u-elena"),
    ).toHaveTextContent("-$50.00");

    // Recent Shared Transactions shows 2026-11 rows only
    const txCard = screen.getByTestId("recent-shared-transactions-card");
    const txTable = within(txCard).getByRole("table", { name: "Recent Shared Transactions" });
    expect(within(txTable).getByText("November Trader Joe's")).toBeInTheDocument();
    expect(within(txTable).getByText("November House Pizza")).toBeInTheDocument();
    expect(within(txTable).getByText("November Gondola Tickets")).toBeInTheDocument();
    expect(within(txTable).queryByText("October ConEd Power")).not.toBeInTheDocument();
    expect(within(txCard).getByTestId("dashboard-tx-mobile-list")).toBeInTheDocument();

    // 2. Step back to closed historical cycle (2026-10) via TopBar cycle picker
    await user.click(screen.getByRole("button", { name: "Previous billing cycle" }));

    expect(replaceMock).toHaveBeenCalledWith(
      "/dashboard?group=all&cycle=2026-10",
      { scroll: false },
    );

    // Settled / Closed Period badge appears in header
    expect(screen.getByTestId("settled-closed-period-badge")).toHaveTextContent(
      "Settled / Closed Period",
    );

    // Cycle-scoped Total Spent & Category Breakdown update to 2026-10 ($180.00)
    await waitFor(() => expect(totalCard).toHaveTextContent("$180.00"));
    expect(totalCard).toHaveTextContent("TOTAL SPENT (OCT 2026)");
    expect(totalCard).toHaveTextContent("2 expenses");
    expect(catCard).toHaveTextContent("$180.00 spent of $4,000.00 Oct 2026 target (4.5%)");
    expect(screen.getByTestId("category-cycle-pill")).toHaveTextContent("Cycle: Oct 1-31");
    expect(catCard).toHaveTextContent("Utilities");
    expect(catCard).toHaveTextContent("Transit & Travel");
    expect(catCard).not.toHaveTextContent("Groceries & Food");

    // Recent Shared Transactions updates to 2026-10 rows
    expect(within(txTable).getByText("October ConEd Power")).toBeInTheDocument();
    expect(within(txTable).getByText("October Rental Car")).toBeInTheDocument();
    expect(within(txTable).queryByText("November Trader Joe's")).not.toBeInTheDocument();

    // Cumulative Peer Balances, Net Settlement Balance, You Owe, and Overall Net Settlement remain unchanged
    expect(screen.getByTestId("kpi-net-settlement-balance")).toHaveTextContent("+$40.00");
    expect(screen.getByTestId("kpi-you-owe")).toHaveTextContent("$50.00");
    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "+$40.00 in your favor",
    );
    expect(
      within(aptGroupBox).getByTestId("peer-balance-amount-u-elena-u-alex"),
    ).toHaveTextContent("+$90.00");
    expect(
      within(tahoeGroupBox).getByTestId("peer-balance-amount-u-alex-u-elena"),
    ).toHaveTextContent("-$50.00");
  });

  it("opens split details on Recent Shared Transactions row click, preserves group & cycle on View all N in Expenses, and enforces locked vs unlocked actions", async () => {
    const user = userEvent.setup();
    mockDashboardFetch({
      expenses: EXPENSES,
      groups: INITIAL_GROUPS,
      settlements: SETTLEMENTS,
      billingCycles: BILLING_CYCLES,
    });
    const init = buildDashboardPayload({
      expenses: EXPENSES,
      groups: INITIAL_GROUPS,
      settlements: SETTLEMENTS,
      billingCycles: BILLING_CYCLES,
      activeGroupId: "all",
      cycleSlug: "2026-11",
    });

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={init.initialCycleExpenses}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={INITIAL_GROUPS}
          initialSettlements={SETTLEMENTS}
          initialBillingCycles={BILLING_CYCLES}
          initialSummary={init.initialSummary}
          initialSimplifiedDebts={init.initialSimplifiedDebts}
        />
      </AppShell>,
    );

    const txCard = screen.getByTestId("recent-shared-transactions-card");
    const viewAllLink = within(txCard).getByTestId("view-all-expenses-link");
    expect(viewAllLink).toHaveTextContent("View all 3 in Expenses");
    expect(viewAllLink).toHaveAttribute("href", "/expenses?group=all&cycle=2026-11");

    // Clicking an unlocked expense row opens split details with Edit Expense & Delete Expense
    await user.click(within(txCard).getByTestId("dashboard-tx-row-exp-nov-2"));
    const unlockedDialog = screen.getByRole("dialog", { name: "November House Pizza" });
    expect(within(unlockedDialog).getByText("Point-in-Time Split Snapshot (EQUAL)")).toBeInTheDocument();
    expect(within(unlockedDialog).getByRole("button", { name: "Edit Expense" })).toBeInTheDocument();
    expect(within(unlockedDialog).getByRole("button", { name: "Delete Expense" })).toBeInTheDocument();
    await user.click(within(unlockedDialog).getByRole("button", { name: "Close" }));

    // Switch to closed cycle 2026-10 and click locked expense row
    await user.click(screen.getByRole("button", { name: "Previous billing cycle" }));
    expect(within(txCard).getByTestId("view-all-expenses-link")).toHaveAttribute(
      "href",
      "/expenses?group=all&cycle=2026-10",
    );

    await waitFor(() => expect(within(txCard).getByTestId("dashboard-tx-row-exp-oct-1")).toBeInTheDocument());
    await user.click(within(txCard).getByTestId("dashboard-tx-row-exp-oct-1"));
    const lockedDialog = screen.getByRole("dialog", { name: "October ConEd Power" });
    await waitFor(() => {
      expect(within(lockedDialog).getByRole("button", { name: "Log Adjustment" })).toBeInTheDocument();
    });
    expect(within(lockedDialog).queryByRole("button", { name: "Edit Expense" })).not.toBeInTheDocument();
    expect(within(lockedDialog).queryByRole("button", { name: "Delete Expense" })).not.toBeInTheDocument();
  });

  it("rolls up All Groups KPIs & Category Breakdown into User.display_currency and keeps single-group strictly in Group.base_currency", async () => {
    const eurShellGroups: ShellGroupSummary[] = [
      SHELL_GROUPS[0],
      {
        ...SHELL_GROUPS[1],
        id: "grp-lisbon",
        name: "Lisbon Retreat",
        slug: "lisbon-retreat",
        baseCurrency: "EUR",
      },
    ];
    const eurGroups: LedgerGroupSummary[] = [
      INITIAL_GROUPS[0],
      {
        ...INITIAL_GROUPS[1],
        id: "grp-lisbon",
        name: "Lisbon Retreat",
        slug: "lisbon-retreat",
        baseCurrency: "EUR",
        operationalBudgetCents: 100000, // €1,000.00
      },
    ];
    const mixedExpenses: ExpenseResource[] = [
      EXPENSES[2], // Apt 4B: $90.00 Groceries & Food (Alex share $30)
      {
        ...EXPENSES[4],
        id: "exp-lisbon-1",
        groupId: "grp-lisbon",
        groupName: "Lisbon Retreat",
        groupBaseCurrency: "EUR",
        currency: "EUR",
        category: "Travel & Fuel",
        amountCents: 10000, // €100.00 -> $108.50 at fallback 1.085
        splitBreakdown: [
          { userId: "u-alex", shareCents: 5000 },
          { userId: "u-elena", shareCents: 5000 },
        ],
      },
    ];

    // 1. All Groups rolls up into User.display_currency (USD)
    mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");
    mockDashboardFetch({
      expenses: mixedExpenses,
      groups: eurGroups,
      userBaseCurrency: "USD",
    });
    const initAll = buildDashboardPayload({
      expenses: mixedExpenses,
      groups: eurGroups,
      activeGroupId: "all",
      cycleSlug: "2026-11",
      userBaseCurrency: "USD",
    });
    const { unmount } = render(
      <AppShell
        groups={eurShellGroups}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
          displayCurrency: "USD",
        }}
      >
        <DashboardClient
          initialExpenses={initAll.initialCycleExpenses}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={eurGroups}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialSummary={initAll.initialSummary}
          initialSimplifiedDebts={initAll.initialSimplifiedDebts}
        />
      </AppShell>,
    );

    // $90.00 + €100.00 * 1.085 ($108.50) = $198.50
    expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("$198.50");
    expect(screen.getByTestId("category-breakdown-card")).toHaveTextContent("$108.50");
    expect(screen.getByTestId("category-breakdown-card")).toHaveTextContent("$90.00");
    unmount();

    // 2. Single-group selection displays strictly in Group.base_currency (EUR)
    mockSearchParams = new URLSearchParams("group=grp-lisbon&cycle=2026-11");
    const initLisbon = buildDashboardPayload({
      expenses: mixedExpenses,
      groups: eurGroups,
      activeGroupId: "grp-lisbon",
      cycleSlug: "2026-11",
      userBaseCurrency: "USD",
    });
    render(
      <AppShell
        groups={eurShellGroups}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
          displayCurrency: "USD",
        }}
      >
        <DashboardClient
          initialExpenses={initLisbon.initialCycleExpenses}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={eurGroups}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialSummary={initLisbon.initialSummary}
          initialSimplifiedDebts={initLisbon.initialSimplifiedDebts}
        />
      </AppShell>,
    );

    expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("€100.00");
    expect(screen.getByTestId("kpi-you-owe")).toHaveTextContent("€50.00");
    expect(screen.getByTestId("kpi-net-settlement-balance")).toHaveTextContent("-€50.00");
    expect(screen.getByTestId("category-breakdown-card")).toHaveTextContent("€100.00 spent of €1,000.00");
  });

  it("styles over-budget progress bar danger (>100%), formats <1% for tiny non-zero categories, and truncates long PAID BY names", () => {
    const overBudgetGroups: LedgerGroupSummary[] = [
      {
        ...INITIAL_GROUPS[0],
        operationalBudgetCents: 10000, // $100.00 budget
      },
    ];
    const longPayerName = "Alexandria-Maximilian-Supercalifragilistic-LongName";
    const overBudgetExpenses: ExpenseResource[] = [
      {
        ...EXPENSES[2],
        id: "exp-big",
        amountCents: 22480, // $224.80 (224.8% of $100 budget)
        payerName: longPayerName,
        paidBy: "u-marcus",
        splitBreakdown: [
          { userId: "u-alex", shareCents: 11240 },
          { userId: "u-marcus", shareCents: 11240 },
        ],
      },
      {
        ...EXPENSES[3],
        id: "exp-tiny",
        category: "Supplies & Misc",
        amountCents: 50, // $0.50 -> ~0.22% -> rounds to 0% -> displays <1%
        splitBreakdown: [
          { userId: "u-alex", shareCents: 25 },
          { userId: "u-marcus", shareCents: 25 },
        ],
      },
    ];

    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
    const initOverBudget = buildDashboardPayload({
      expenses: overBudgetExpenses,
      groups: overBudgetGroups,
      activeGroupId: "grp-apt4b",
      cycleSlug: "2026-11",
    });
    render(
      <AppShell
        groups={[SHELL_GROUPS[0]]}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={initOverBudget.initialCycleExpenses}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={overBudgetGroups}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialSummary={initOverBudget.initialSummary}
          initialSimplifiedDebts={initOverBudget.initialSimplifiedDebts}
        />
      </AppShell>,
    );

    const catCard = screen.getByTestId("category-breakdown-card");
    const progressBar = within(catCard).getByRole("progressbar", {
      name: "Monthly category spending breakdown",
    });
    expect(progressBar.firstElementChild).toHaveClass("bg-danger");
    expect(within(catCard).getByTestId("category-row-1")).toHaveTextContent("<1%");

    const txTable = within(screen.getByTestId("recent-shared-transactions-card")).getByRole(
      "table",
      { name: "Recent Shared Transactions" },
    );
    const payerCell = within(txTable).getByText(longPayerName);
    expect(payerCell).toHaveAttribute("title", longPayerName);
    expect(payerCell).toHaveClass("max-w-40", "truncate");
  });
});
