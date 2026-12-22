// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";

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

import { DashboardClient } from "@/app/(app)/dashboard/components/dashboard-client";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { AppShell } from "@/components/shell/app-shell";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import type { UserResource } from "@/dto/users";
import type { DashboardClientProps } from "@/app/(app)/dashboard/components/dashboard-client";

const USERS: Record<string, UserResource> = {
  "u-alex": {
    id: "u-alex",
    fullName: "Alex Rivera",
    email: "alex@example.com",
    avatarUrl: null,
  },
  "u-elena": {
    id: "u-elena",
    fullName: "Elena Rostova",
    email: "elena@example.com",
    avatarUrl: null,
  },
  "u-marcus": {
    id: "u-marcus",
    fullName: "Marcus Vance",
    email: "marcus@example.com",
    avatarUrl: null,
  },
};

const SHELL_GROUPS: (ReturnType<typeof composeShellState>["groups"][number] & {
  allowAnyMemberAddExpense?: boolean;
  requireReceiptOver100?: boolean;
  members?: Array<{
    id: string;
    fullName: string;
    email?: string;
    avatarUrl?: string | null;
    sharePercentage?: number;
    shareUnits?: number;
  }>;
})[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    activeSplitCount: 3,
    members: [
      { id: "u-alex", fullName: "Alex Rivera" },
      { id: "u-elena", fullName: "Elena Rostova" },
      { id: "u-marcus", fullName: "Marcus Vance" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski",
    groupType: "TRIP",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    activeSplitCount: 1,
    members: [
      { id: "u-alex", fullName: "Alex Rivera" },
      { id: "u-elena", fullName: "Elena Rostova" },
    ],
  },
];

const INITIAL_GROUPS: NonNullable<
  DashboardClientProps["initialGroups"]
>[number][] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 300000,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
      { userId: "u-marcus", fullName: "Marcus Vance", status: "ACTIVE" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 100000,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
    ],
  },
];

const EXPENSES: ExpenseResource[] = [
  {
    id: "exp-oct-1",
    groupId: "grp-apt4b",
    createdBy: "u-alex",
    paidBy: "u-alex",
    payer: USERS["u-alex"],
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
    isLocked: true,
    createdAt: "2026-10-14T15:00:00.000Z",
    updatedAt: "2026-10-14T15:00:00.000Z",
  },
  {
    id: "exp-oct-2",
    groupId: "grp-tahoe",
    createdBy: "u-elena",
    paidBy: "u-elena",
    payer: USERS["u-elena"],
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
    isLocked: true,
    createdAt: "2026-10-20T18:30:00.000Z",
    updatedAt: "2026-10-20T18:30:00.000Z",
  },
  {
    id: "exp-nov-1",
    groupId: "grp-apt4b",
    createdBy: "u-marcus",
    paidBy: "u-marcus",
    payer: USERS["u-marcus"],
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
    isLocked: false,
    createdAt: "2026-11-05T14:00:00.000Z",
    updatedAt: "2026-11-05T14:00:00.000Z",
  },
  {
    id: "exp-nov-2",
    groupId: "grp-apt4b",
    createdBy: "u-alex",
    paidBy: "u-alex",
    payer: USERS["u-alex"],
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
    isLocked: false,
    createdAt: "2026-11-11T20:00:00.000Z",
    updatedAt: "2026-11-11T20:00:00.000Z",
  },
  {
    id: "exp-nov-3",
    groupId: "grp-tahoe",
    createdBy: "u-elena",
    paidBy: "u-elena",
    payer: USERS["u-elena"],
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
    isLocked: false,
    createdAt: "2026-11-16T10:00:00.000Z",
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
];

const BILLING_CYCLES: BillingCycleResource[] = [
  {
    id: "bc-apt-oct",
    groupId: "grp-apt4b",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    status: "CLOSED",
    closedBy: "u-alex",
    closedAt: "2026-11-01T00:00:00.000Z",
  },
  {
    id: "bc-tahoe-oct",
    groupId: "grp-tahoe",
    periodStart: "2026-10-01",
    periodEnd: "2026-10-31",
    status: "CLOSED",
    closedBy: "u-alex",
    closedAt: "2026-11-01T00:00:00.000Z",
  },
];

const INITIAL_BALANCES: GroupBalanceResource[] = [
  {
    groupId: "grp-apt4b",
    userId: "u-alex",
    user: USERS["u-alex"],
    currency: "USD",
    balanceCents: 9000,
    unsettledExpenseCount: 3,
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
  {
    groupId: "grp-apt4b",
    userId: "u-elena",
    user: USERS["u-elena"],
    currency: "USD",
    balanceCents: -9000,
    unsettledExpenseCount: 3,
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
  {
    groupId: "grp-tahoe",
    userId: "u-alex",
    user: USERS["u-alex"],
    currency: "USD",
    balanceCents: -5000,
    unsettledExpenseCount: 2,
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
  {
    groupId: "grp-tahoe",
    userId: "u-elena",
    user: USERS["u-elena"],
    currency: "USD",
    balanceCents: 5000,
    unsettledExpenseCount: 2,
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
];

const INITIAL_DEBTS: GroupDebtResource[] = [
  {
    id: "debt-apt-1",
    groupId: "grp-apt4b",
    payerId: "u-elena",
    payer: USERS["u-elena"],
    recipientId: "u-alex",
    recipient: USERS["u-alex"],
    amountCents: 9000,
    currency: "USD",
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
  {
    id: "debt-tahoe-1",
    groupId: "grp-tahoe",
    payerId: "u-alex",
    payer: USERS["u-alex"],
    recipientId: "u-elena",
    recipient: USERS["u-elena"],
    amountCents: 5000,
    currency: "USD",
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
];

const CYCLE_SUMMARIES_NOV: GroupCycleSummaryResource[] = [
  {
    id: "gcs-apt-nov",
    groupId: "grp-apt4b",
    billingCycleId: null,
    cycleSlug: "2026-11",
    currency: "USD",
    totalExpensesCents: 15000,
    totalSettledCents: 0,
    transactionCount: 2,
    categoryTotals: [
      { category: "Groceries & Food", amountCents: 9000, transactionCount: 1 },
      { category: "Dining Out", amountCents: 6000, transactionCount: 1 },
    ],
    memberTotals: [
      { userId: "u-alex", paidCents: 6000, shareCents: 5000 },
      { userId: "u-elena", paidCents: 0, shareCents: 5000 },
      { userId: "u-marcus", paidCents: 9000, shareCents: 5000 },
    ],
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
  {
    id: "gcs-tahoe-nov",
    groupId: "grp-tahoe",
    billingCycleId: null,
    cycleSlug: "2026-11",
    currency: "USD",
    totalExpensesCents: 4000,
    totalSettledCents: 0,
    transactionCount: 1,
    categoryTotals: [
      { category: "Entertainment", amountCents: 4000, transactionCount: 1 },
    ],
    memberTotals: [
      { userId: "u-alex", paidCents: 0, shareCents: 2000 },
      { userId: "u-elena", paidCents: 4000, shareCents: 2000 },
    ],
    updatedAt: "2026-11-16T10:00:00.000Z",
  },
];

const CYCLE_SUMMARIES_OCT: GroupCycleSummaryResource[] = [
  {
    id: "gcs-apt-oct",
    groupId: "grp-apt4b",
    billingCycleId: "bc-apt-oct",
    cycleSlug: "2026-10",
    currency: "USD",
    totalExpensesCents: 12000,
    totalSettledCents: 0,
    transactionCount: 1,
    categoryTotals: [
      { category: "Utilities", amountCents: 12000, transactionCount: 1 },
    ],
    memberTotals: [
      { userId: "u-alex", paidCents: 12000, shareCents: 4000 },
      { userId: "u-elena", paidCents: 0, shareCents: 4000 },
      { userId: "u-marcus", paidCents: 0, shareCents: 4000 },
    ],
    updatedAt: "2026-10-31T23:59:59.000Z",
  },
  {
    id: "gcs-tahoe-oct",
    groupId: "grp-tahoe",
    billingCycleId: "bc-tahoe-oct",
    cycleSlug: "2026-10",
    currency: "USD",
    totalExpensesCents: 6000,
    totalSettledCents: 0,
    transactionCount: 1,
    categoryTotals: [
      { category: "Transit & Travel", amountCents: 6000, transactionCount: 1 },
    ],
    memberTotals: [
      { userId: "u-alex", paidCents: 0, shareCents: 3000 },
      { userId: "u-elena", paidCents: 6000, shareCents: 3000 },
    ],
    updatedAt: "2026-10-31T23:59:59.000Z",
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

function mockFlatDashboardFetch(params: {
  expenses: ExpenseResource[];
  balances?: GroupBalanceResource[];
  debts?: GroupDebtResource[];
  summariesByCycle?: Record<string, GroupCycleSummaryResource[]>;
  settlements?: SettlementResource[];
  billingCycles?: BillingCycleResource[];
}) {
  const {
    expenses,
    balances = INITIAL_BALANCES,
    debts = INITIAL_DEBTS,
    summariesByCycle = {
      "2026-11": CYCLE_SUMMARIES_NOV,
      "2026-10": CYCLE_SUMMARIES_OCT,
    },
    settlements = SETTLEMENTS,
    billingCycles = BILLING_CYCLES,
  } = params;

  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const parsed = new URL(url, "http://localhost");
    const path = parsed.pathname;

    if (path === "/api/realtime/events") {
      return new Response(
        JSON.stringify({
          data: {
            cursor: "2026-11-16T12:00:00.000Z",
            notifications: [],
            unreadCount: 0,
            ledgerUpdatedAt: null,
            hasChanges: false,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path === "/api/fx") {
      return new Response(JSON.stringify({ data: { rate: 1.085 } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/expenses") {
      const cycleSlug = parsed.searchParams.get("cycleSlug") || "2026-11";
      const groupId = parsed.searchParams.get("groupId");
      const filtered = expenses.filter(
        (e) =>
          e.expenseDate.startsWith(cycleSlug) &&
          (!groupId || groupId === "all" || e.groupId === groupId),
      );
      return new Response(
        JSON.stringify({
          data: filtered,
          meta: { totalCount: filtered.length, cycleSlug },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path === "/api/notifications") {
      return new Response(
        JSON.stringify({
          data: [],
          meta: { totalCount: 0, limit: 30, unreadCount: 0 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path === "/api/reminders") {
      return new Response(
        JSON.stringify({ data: [], meta: { totalCount: 0 } }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        },
      );
    }
    if (path === "/api/group-balances/active") {
      return new Response(JSON.stringify({ data: balances }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/group-debts") {
      return new Response(JSON.stringify({ data: debts }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/group-cycle-summaries") {
      const cycleSlug = parsed.searchParams.get("cycleSlug") || "2026-11";
      const list = summariesByCycle[cycleSlug] ?? [];
      return new Response(JSON.stringify({ data: list }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    const groupMatch =
      /^\/api\/groups\/([^/]+)\/(balances|debts|cycle-summaries)$/.exec(path);
    if (groupMatch) {
      const [, gId, kind] = groupMatch;
      if (kind === "balances") {
        return new Response(
          JSON.stringify({ data: balances.filter((b) => b.groupId === gId) }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (kind === "debts") {
        return new Response(
          JSON.stringify({ data: debts.filter((d) => d.groupId === gId) }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (kind === "cycle-summaries") {
        const cycleSlug = parsed.searchParams.get("cycleSlug") || "2026-11";
        const list = (summariesByCycle[cycleSlug] ?? []).filter(
          (s) => s.groupId === gId,
        );
        return new Response(JSON.stringify({ data: list }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
    }
    if (path === "/api/settlements") {
      const gId = parsed.searchParams.get("groupId");
      return new Response(
        JSON.stringify({
          data: settlements.filter((s) => !gId || s.groupId === gId),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path === "/api/billing-cycles") {
      const gId = parsed.searchParams.get("groupId");
      return new Response(
        JSON.stringify({
          data: billingCycles.filter((bc) => !gId || bc.groupId === gId),
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
}

describe("Issue #84 — Dashboard overview: cycle-scoped spend vs cumulative balances", () => {
  it("updates Total Spent, Category Breakdown, Recent Shared Transactions & Closed Period badge on ?cycle= switch while Peer Balances remain cumulative", async () => {
    const user = userEvent.setup();
    mockFlatDashboardFetch({ expenses: EXPENSES });
    const novExpenses = EXPENSES.filter((e) =>
      e.expenseDate.startsWith("2026-11"),
    );

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <DashboardClient
          initialExpenses={novExpenses}
          initialTotalExpenseCount={novExpenses.length}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={INITIAL_GROUPS}
          initialBalances={INITIAL_BALANCES}
          initialDebts={INITIAL_DEBTS}
          initialCycleSummaries={CYCLE_SUMMARIES_NOV}
          initialPrevCycleSummaries={CYCLE_SUMMARIES_OCT}
          initialSettlements={SETTLEMENTS}
          initialBillingCycles={BILLING_CYCLES}
        />
      </AppShell>,
    );

    expect(
      screen.queryByTestId("settled-closed-period-badge"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Filter dashboard by group"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /Simplify/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/Live Sync/i)).not.toBeInTheDocument();

    const totalCard = screen.getByTestId("kpi-total-spent");
    expect(totalCard).toHaveTextContent("TOTAL SPENT (NOV 2026)");
    expect(totalCard).toHaveTextContent("$190.00");
    expect(totalCard).toHaveTextContent("+5.6% vs Oct 2026");
    expect(totalCard).toHaveTextContent("3 expenses");
    expect(totalCard).toHaveTextContent("Your share");
    expect(totalCard).toHaveTextContent("$70.00");
    expect(totalCard).toHaveTextContent("Budget utilization: 4.8%");

    const catCard = screen.getByTestId("category-breakdown-card");
    expect(catCard).toHaveTextContent(
      "$190.00 spent of $4,000.00 Nov 2026 target (4.8%)",
    );
    expect(screen.getByTestId("category-cycle-pill")).toHaveTextContent(
      "Cycle: Nov 1-30",
    );
    expect(catCard).toHaveTextContent("Groceries & Food");
    expect(catCard).toHaveTextContent("Dining Out");
    expect(catCard).toHaveTextContent("Entertainment");
    expect(catCard).not.toHaveTextContent("Utilities");

    const netCard = screen.getByTestId("kpi-net-settlement-balance");
    expect(netCard).toHaveTextContent("NET SETTLEMENT BALANCE");
    expect(netCard).toHaveTextContent("+$40.00");
    expect(netCard).toHaveTextContent("You are owed $90.00 · You owe $50.00");
    expect(netCard).toHaveTextContent(
      "All settlements verified across 2 groups",
    );

    const oweCard = screen.getByTestId("kpi-you-owe");
    expect(oweCard).toHaveTextContent("$50.00");
    expect(oweCard).not.toHaveTextContent("-$50.00");
    expect(oweCard).toHaveTextContent("1 pending balance · 1 peer");
    expect(oweCard).toHaveTextContent("Next auto-reconciliation:");

    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "+$40.00 in your favor",
    );

    const aptGroupBox = screen.getByTestId("peer-balance-group-grp-apt4b");
    const tahoeGroupBox = screen.getByTestId("peer-balance-group-grp-tahoe");
    expect(
      within(aptGroupBox).getByTestId("peer-balance-amount-u-elena-u-alex"),
    ).toHaveTextContent("+$90.00");
    expect(
      within(tahoeGroupBox).getByTestId("peer-balance-amount-u-alex-u-elena"),
    ).toHaveTextContent("-$50.00");

    const txCard = screen.getByTestId("recent-shared-transactions-card");
    const txTable = within(txCard).getByRole("table", {
      name: "Recent Shared Transactions",
    });
    expect(
      within(txTable).getByText("November Trader Joe's"),
    ).toBeInTheDocument();
    expect(
      within(txTable).getByText("November House Pizza"),
    ).toBeInTheDocument();
    expect(
      within(txTable).getByText("November Gondola Tickets"),
    ).toBeInTheDocument();
    expect(
      within(txTable).queryByText("October ConEd Power"),
    ).not.toBeInTheDocument();
    expect(
      within(txCard).getByTestId("dashboard-tx-mobile-list"),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Previous billing cycle" }),
    );
    expect(replaceMock).toHaveBeenCalledWith(
      "/dashboard?group=all&cycle=2026-10",
      { scroll: false },
    );

    await waitFor(() =>
      expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent(
        "$180.00",
      ),
    );
    expect(screen.getByTestId("settled-closed-period-badge")).toHaveTextContent(
      "Settled / Closed Period",
    );

    const octTotalCard = screen.getByTestId("kpi-total-spent");
    const octCatCard = screen.getByTestId("category-breakdown-card");
    const octTxTable = within(
      screen.getByTestId("recent-shared-transactions-card"),
    ).getByRole("table", { name: "Recent Shared Transactions" });
    expect(octTotalCard).toHaveTextContent("TOTAL SPENT (OCT 2026)");
    expect(octTotalCard).toHaveTextContent("2 expenses");
    expect(octCatCard).toHaveTextContent(
      "$180.00 spent of $4,000.00 Oct 2026 target (4.5%)",
    );
    expect(screen.getByTestId("category-cycle-pill")).toHaveTextContent(
      "Cycle: Oct 1-31",
    );
    expect(octCatCard).toHaveTextContent("Utilities");
    expect(octCatCard).toHaveTextContent("Transit & Travel");
    expect(octCatCard).not.toHaveTextContent("Groceries & Food");

    expect(
      within(octTxTable).getByText("October ConEd Power"),
    ).toBeInTheDocument();
    expect(
      within(octTxTable).getByText("October Rental Car"),
    ).toBeInTheDocument();
    expect(
      within(octTxTable).queryByText("November Trader Joe's"),
    ).not.toBeInTheDocument();

    expect(screen.getByTestId("kpi-net-settlement-balance")).toHaveTextContent(
      "+$40.00",
    );
    expect(screen.getByTestId("kpi-you-owe")).toHaveTextContent("$50.00");
    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "+$40.00 in your favor",
    );
  });

  it("opens split details on Recent Shared Transactions row click, preserves group & cycle on View all N in Expenses, and enforces locked vs unlocked actions", async () => {
    const user = userEvent.setup();
    mockFlatDashboardFetch({ expenses: EXPENSES });
    const novExpenses = EXPENSES.filter((e) =>
      e.expenseDate.startsWith("2026-11"),
    );

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <DashboardClient
          initialExpenses={novExpenses}
          initialTotalExpenseCount={novExpenses.length}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={INITIAL_GROUPS}
          initialBalances={INITIAL_BALANCES}
          initialDebts={INITIAL_DEBTS}
          initialCycleSummaries={CYCLE_SUMMARIES_NOV}
          initialPrevCycleSummaries={CYCLE_SUMMARIES_OCT}
          initialSettlements={SETTLEMENTS}
          initialBillingCycles={BILLING_CYCLES}
        />
      </AppShell>,
    );

    const txCard = screen.getByTestId("recent-shared-transactions-card");
    const viewAllLink = within(txCard).getByTestId("view-all-expenses-link");
    expect(viewAllLink).toHaveTextContent("View all 3 in Expenses");
    expect(viewAllLink).toHaveAttribute(
      "href",
      "/expenses?group=all&cycle=2026-11",
    );

    await user.click(within(txCard).getByTestId("dashboard-tx-row-exp-nov-2"));
    const unlockedDialog = screen.getByRole("dialog", {
      name: "November House Pizza",
    });
    expect(
      within(unlockedDialog).getByText("Point-in-Time Split Snapshot (EQUAL)"),
    ).toBeInTheDocument();
    expect(
      within(unlockedDialog).getByRole("button", { name: "Edit Expense" }),
    ).toBeInTheDocument();
    expect(
      within(unlockedDialog).getByRole("button", { name: "Delete Expense" }),
    ).toBeInTheDocument();
    await user.click(
      within(unlockedDialog).getByRole("button", { name: "Close" }),
    );

    await user.click(
      screen.getByRole("button", { name: "Previous billing cycle" }),
    );
    await waitFor(() =>
      expect(
        within(
          screen.getByTestId("recent-shared-transactions-card"),
        ).getByTestId("view-all-expenses-link"),
      ).toHaveAttribute("href", "/expenses?group=all&cycle=2026-10"),
    );

    const octTxCard = screen.getByTestId("recent-shared-transactions-card");
    await waitFor(() =>
      expect(
        within(octTxCard).getByTestId("dashboard-tx-row-exp-oct-1"),
      ).toBeInTheDocument(),
    );
    await user.click(
      within(octTxCard).getByTestId("dashboard-tx-row-exp-oct-1"),
    );
    const lockedDialog = screen.getByRole("dialog", {
      name: "October ConEd Power",
    });
    await waitFor(() => {
      expect(
        within(lockedDialog).getByRole("button", { name: "Log Adjustment" }),
      ).toBeInTheDocument();
    });
    expect(
      within(lockedDialog).queryByRole("button", { name: "Edit Expense" }),
    ).not.toBeInTheDocument();
    expect(
      within(lockedDialog).queryByRole("button", { name: "Delete Expense" }),
    ).not.toBeInTheDocument();
  });

  it("rolls up All Groups KPIs & Category Breakdown into User.display_currency and keeps single-group strictly in Group.base_currency", async () => {
    const eurShellGroups: (ReturnType<
      typeof composeShellState
    >["groups"][number] & {
      allowAnyMemberAddExpense?: boolean;
      requireReceiptOver100?: boolean;
      members?: Array<{
        id: string;
        fullName: string;
        email?: string;
        avatarUrl?: string | null;
        sharePercentage?: number;
        shareUnits?: number;
      }>;
    })[] = [
      SHELL_GROUPS[0],
      {
        ...SHELL_GROUPS[1],
        id: "grp-lisbon",
        name: "Lisbon Retreat",
        slug: "lisbon-retreat",
        baseCurrency: "EUR",
      },
    ];
    const eurGroups: NonNullable<
      DashboardClientProps["initialGroups"]
    >[number][] = [
      INITIAL_GROUPS[0],
      {
        ...INITIAL_GROUPS[1],
        id: "grp-lisbon",
        name: "Lisbon Retreat",
        slug: "lisbon-retreat",
        baseCurrency: "EUR",
        operationalBudgetCents: 100000,
      },
    ];
    const mixedExpenses: ExpenseResource[] = [
      EXPENSES[2],
      {
        ...EXPENSES[4],
        id: "exp-lisbon-1",
        groupId: "grp-lisbon",
        currency: "EUR",
        category: "Travel & Fuel",
        amountCents: 10000,
        splitBreakdown: [
          { userId: "u-alex", shareCents: 5000 },
          { userId: "u-elena", shareCents: 5000 },
        ],
      },
    ];
    const mixedSummaries: GroupCycleSummaryResource[] = [
      {
        id: "gcs-apt-mix",
        groupId: "grp-apt4b",
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "USD",
        totalExpensesCents: 9000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [
          {
            category: "Groceries & Food",
            amountCents: 9000,
            transactionCount: 1,
          },
        ],
        memberTotals: [{ userId: "u-alex", paidCents: 0, shareCents: 3000 }],
        updatedAt: "2026-11-16T10:00:00.000Z",
      },
      {
        id: "gcs-lisbon-mix",
        groupId: "grp-lisbon",
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "EUR",
        totalExpensesCents: 10000,
        totalSettledCents: 0,
        transactionCount: 1,
        categoryTotals: [
          {
            category: "Travel & Fuel",
            amountCents: 10000,
            transactionCount: 1,
          },
        ],
        memberTotals: [{ userId: "u-alex", paidCents: 0, shareCents: 5000 }],
        updatedAt: "2026-11-16T10:00:00.000Z",
      },
    ];
    const lisbonDebts: GroupDebtResource[] = [
      {
        id: "debt-lisbon-1",
        groupId: "grp-lisbon",
        payerId: "u-alex",
        payer: USERS["u-alex"],
        recipientId: "u-elena",
        recipient: USERS["u-elena"],
        amountCents: 5000,
        currency: "EUR",
        updatedAt: "2026-11-16T10:00:00.000Z",
      },
    ];

    mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");
    mockFlatDashboardFetch({
      expenses: mixedExpenses,
      debts: lisbonDebts,
      summariesByCycle: { "2026-11": mixedSummaries },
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
          initialExpenses={mixedExpenses}
          initialTotalExpenseCount={mixedExpenses.length}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={eurGroups}
          initialDebts={lisbonDebts}
          initialCycleSummaries={mixedSummaries}
          initialFxRates={{ EUR: 1.085 }}
        />
      </AppShell>,
    );

    expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("$198.50");
    expect(screen.getByTestId("category-breakdown-card")).toHaveTextContent(
      "$108.50",
    );
    expect(screen.getByTestId("category-breakdown-card")).toHaveTextContent(
      "$90.00",
    );
    unmount();

    mockSearchParams = new URLSearchParams("group=grp-lisbon&cycle=2026-11");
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
          initialExpenses={[mixedExpenses[1]]}
          initialTotalExpenseCount={1}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={eurGroups}
          initialDebts={lisbonDebts}
          initialCycleSummaries={[mixedSummaries[1]]}
        />
      </AppShell>,
    );

    expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("€100.00");
    expect(screen.getByTestId("kpi-you-owe")).toHaveTextContent("€50.00");
    expect(screen.getByTestId("kpi-net-settlement-balance")).toHaveTextContent(
      "-€50.00",
    );
    expect(screen.getByTestId("category-breakdown-card")).toHaveTextContent(
      "€100.00 spent of €1,000.00",
    );
  });

  it("styles over-budget progress bar danger (>100%), formats <1% for tiny non-zero categories, and truncates long PAID BY names", () => {
    const overBudgetGroups: NonNullable<
      DashboardClientProps["initialGroups"]
    >[number][] = [{ ...INITIAL_GROUPS[0], operationalBudgetCents: 10000 }];
    const longPayerName = "Alexandria-Maximilian-Supercalifragilistic-LongName";
    const overBudgetExpenses: ExpenseResource[] = [
      {
        ...EXPENSES[2],
        id: "exp-big",
        amountCents: 22480,
        paidBy: "u-marcus",
        payer: { ...USERS["u-marcus"], fullName: longPayerName },
        splitBreakdown: [
          { userId: "u-alex", shareCents: 11240 },
          { userId: "u-marcus", shareCents: 11240 },
        ],
      },
      {
        ...EXPENSES[3],
        id: "exp-tiny",
        category: "Supplies & Misc",
        amountCents: 50,
        splitBreakdown: [
          { userId: "u-alex", shareCents: 25 },
          { userId: "u-marcus", shareCents: 25 },
        ],
      },
    ];
    const overBudgetSummaries: GroupCycleSummaryResource[] = [
      {
        id: "gcs-over",
        groupId: "grp-apt4b",
        billingCycleId: null,
        cycleSlug: "2026-11",
        currency: "USD",
        totalExpensesCents: 22530,
        totalSettledCents: 0,
        transactionCount: 2,
        categoryTotals: [
          {
            category: "Groceries & Food",
            amountCents: 22480,
            transactionCount: 1,
          },
          { category: "Supplies & Misc", amountCents: 50, transactionCount: 1 },
        ],
        memberTotals: [{ userId: "u-alex", paidCents: 50, shareCents: 11265 }],
        updatedAt: "2026-11-16T10:00:00.000Z",
      },
    ];

    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
    mockFlatDashboardFetch({
      expenses: overBudgetExpenses,
      summariesByCycle: { "2026-11": overBudgetSummaries },
    });
    render(
      <AppShell
        groups={[SHELL_GROUPS[0]]}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <DashboardClient
          initialExpenses={overBudgetExpenses}
          initialTotalExpenseCount={2}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={overBudgetGroups}
          initialCycleSummaries={overBudgetSummaries}
        />
      </AppShell>,
    );

    const catCard = screen.getByTestId("category-breakdown-card");
    const progressBar = within(catCard).getByRole("progressbar", {
      name: "Monthly category spending breakdown",
    });
    expect(progressBar.firstElementChild).toHaveClass("bg-danger");
    expect(within(catCard).getByTestId("category-row-1")).toHaveTextContent(
      "<1%",
    );

    const txTable = within(
      screen.getByTestId("recent-shared-transactions-card"),
    ).getByRole("table", { name: "Recent Shared Transactions" });
    const payerCell = within(txTable).getByText(longPayerName);
    expect(payerCell).toHaveAttribute("title", longPayerName);
    expect(payerCell).toHaveClass("max-w-40", "truncate");
  });

  it("merges newly created active group from ActiveGroupContext and updates Dashboard without freezing on prior group data", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");

    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const parsed = new URL(url, "http://localhost");
        const path = parsed.pathname;

        if (path === "/api/realtime/events") {
          return new Response(
            JSON.stringify({
              data: {
                cursor: "2026-11-16T12:00:00.000Z",
                notifications: [],
                unreadCount: 0,
                ledgerUpdatedAt: null,
                hasChanges: false,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (path === "/api/expenses") {
          const groupId = parsed.searchParams.get("groupId");
          if (groupId === "grp-new-active") {
            return new Response(
              JSON.stringify({ error: "No expenses found" }),
              {
                status: 404,
                headers: { "Content-Type": "application/json" },
              },
            );
          }
          const filtered = EXPENSES.filter(
            (e) =>
              e.expenseDate.startsWith("2026-11") && e.groupId === "grp-apt4b",
          );
          return new Response(
            JSON.stringify({
              data: filtered,
              meta: { totalCount: filtered.length, cycleSlug: "2026-11" },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (path === "/api/reminders") {
          return new Response(JSON.stringify({ error: "Not found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (
          path.includes("grp-new-active") ||
          parsed.searchParams.get("groupId") === "grp-new-active"
        ) {
          return new Response(JSON.stringify({ error: "Not found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (path === "/api/groups/grp-apt4b/balances") {
          return new Response(
            JSON.stringify({
              data: INITIAL_BALANCES.filter((b) => b.groupId === "grp-apt4b"),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (path === "/api/groups/grp-apt4b/debts") {
          return new Response(
            JSON.stringify({
              data: INITIAL_DEBTS.filter((d) => d.groupId === "grp-apt4b"),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (path === "/api/groups/grp-apt4b/cycle-summaries") {
          const cycleSlug = parsed.searchParams.get("cycleSlug") || "2026-11";
          const source =
            cycleSlug === "2026-11" ? CYCLE_SUMMARIES_NOV : CYCLE_SUMMARIES_OCT;
          return new Response(
            JSON.stringify({
              data: source.filter((s) => s.groupId === "grp-apt4b"),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      });

    function AddGroupTrigger() {
      const { upsertGroup } = useActiveGroup();
      return (
        <button
          id="test-add-active-group-btn"
          type="button"
          onClick={() =>
            upsertGroup(
              {
                id: "grp-new-active",
                name: "Kyoto Trip",
                slug: "kyoto-trip",
                groupType: "TRIP",
                status: "ACTIVE",
                baseCurrency: "USD",
                splitMode: "EQUAL",
                activeSplitCount: 0,
                currentUserRole: "ADMIN",
                currentUserStatus: "ACTIVE",
                members: [{ id: "u-alex", fullName: "Alex Rivera" }],
              },
              { activate: true },
            )
          }
        >
          Activate Kyoto Trip
        </button>
      );
    }

    const aptNovExpenses = EXPENSES.filter(
      (e) => e.expenseDate.startsWith("2026-11") && e.groupId === "grp-apt4b",
    );

    render(
      <AppShell
        groups={[SHELL_GROUPS[0]]}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <AddGroupTrigger />
        <DashboardClient
          initialExpenses={aptNovExpenses}
          initialTotalExpenseCount={aptNovExpenses.length}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={[INITIAL_GROUPS[0]]}
          initialBalances={INITIAL_BALANCES.filter(
            (b) => b.groupId === "grp-apt4b",
          )}
          initialDebts={INITIAL_DEBTS.filter((d) => d.groupId === "grp-apt4b")}
          initialCycleSummaries={[CYCLE_SUMMARIES_NOV[0]]}
          initialPrevCycleSummaries={[CYCLE_SUMMARIES_OCT[0]]}
          initialSettlements={[]}
          initialBillingCycles={[BILLING_CYCLES[0]]}
        />
      </AppShell>,
    );

    expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("$150.00");
    expect(screen.getAllByText("November Trader Joe's").length).toBeGreaterThan(
      0,
    );

    await user.click(
      screen.getByRole("button", { name: "Activate Kyoto Trip" }),
    );

    await waitFor(() => {
      expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("$0.00");
    });
    expect(screen.queryByText("November Trader Joe's")).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Unable to refresh dashboard data/i),
    ).not.toBeInTheDocument();
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).includes("/api/groups/grp-new-active/balances"),
      ),
    ).toBe(true);
  });

  it("renders dashboard-group-loading skeleton while switching active groups and displays new group data once resolved", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");

    const tahoeDeferred: { resolve?: () => void } = {};
    const tahoeGate = new Promise<void>((resolve) => {
      tahoeDeferred.resolve = resolve;
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const parsed = new URL(url, "http://localhost");
      const path = parsed.pathname;

      if (path === "/api/realtime/events") {
        return new Response(
          JSON.stringify({
            data: {
              cursor: "2026-11-16T12:00:00.000Z",
              notifications: [],
              unreadCount: 0,
              ledgerUpdatedAt: null,
              hasChanges: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }

      if (
        path.includes("grp-tahoe") ||
        parsed.searchParams.get("groupId") === "grp-tahoe"
      ) {
        await tahoeGate;
      }

      if (path === "/api/expenses") {
        const groupId = parsed.searchParams.get("groupId");
        const filtered = EXPENSES.filter(
          (e) =>
            e.expenseDate.startsWith("2026-11") &&
            (!groupId || groupId === "all" || e.groupId === groupId),
        );
        return new Response(
          JSON.stringify({
            data: filtered,
            meta: { totalCount: filtered.length, cycleSlug: "2026-11" },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (path === "/api/reminders") {
        return new Response(
          JSON.stringify({ data: [], meta: { totalCount: 0 } }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      const groupMatch =
        /^\/api\/groups\/([^/]+)\/(balances|debts|cycle-summaries)$/.exec(path);
      if (groupMatch) {
        const [, gId, kind] = groupMatch;
        if (kind === "balances") {
          return new Response(
            JSON.stringify({
              data: INITIAL_BALANCES.filter((b) => b.groupId === gId),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (kind === "debts") {
          return new Response(
            JSON.stringify({
              data: INITIAL_DEBTS.filter((d) => d.groupId === gId),
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (kind === "cycle-summaries") {
          const cycleSlug = parsed.searchParams.get("cycleSlug") || "2026-11";
          const source =
            cycleSlug === "2026-11" ? CYCLE_SUMMARIES_NOV : CYCLE_SUMMARIES_OCT;
          return new Response(
            JSON.stringify({ data: source.filter((s) => s.groupId === gId) }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });

    function SwitchToTahoeTrigger() {
      const { setActiveGroup } = useActiveGroup();
      return (
        <button
          id="test-switch-tahoe-btn"
          type="button"
          onClick={() => setActiveGroup("grp-tahoe")}
        >
          Switch to Tahoe
        </button>
      );
    }

    const aptNovExpenses = EXPENSES.filter(
      (e) => e.expenseDate.startsWith("2026-11") && e.groupId === "grp-apt4b",
    );

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <SwitchToTahoeTrigger />
        <DashboardClient
          initialExpenses={aptNovExpenses}
          initialTotalExpenseCount={aptNovExpenses.length}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={INITIAL_GROUPS}
          initialBalances={INITIAL_BALANCES.filter(
            (b) => b.groupId === "grp-apt4b",
          )}
          initialDebts={INITIAL_DEBTS.filter((d) => d.groupId === "grp-apt4b")}
          initialCycleSummaries={[CYCLE_SUMMARIES_NOV[0]]}
          initialPrevCycleSummaries={[CYCLE_SUMMARIES_OCT[0]]}
          initialSettlements={[]}
          initialBillingCycles={[BILLING_CYCLES[0]]}
        />
      </AppShell>,
    );

    expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("$150.00");

    await user.click(screen.getByRole("button", { name: "Switch to Tahoe" }));

    const loadingRegion = screen.getByTestId("dashboard-group-loading");
    expect(loadingRegion).toHaveAttribute("role", "status");
    expect(
      screen.queryByText(/No recent transactions/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId("kpi-total-spent")).not.toBeInTheDocument();

    tahoeDeferred.resolve?.();

    await waitFor(() => {
      expect(
        screen.queryByTestId("dashboard-group-loading"),
      ).not.toBeInTheDocument();
      expect(screen.getByTestId("kpi-total-spent")).toHaveTextContent("$40.00");
    });
    expect(
      screen.getAllByText("November Gondola Tickets").length,
    ).toBeGreaterThan(0);
  });
});
