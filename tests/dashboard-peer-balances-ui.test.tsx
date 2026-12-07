// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refreshMock = vi.fn();
const replaceMock = vi.fn();
const pushMock = vi.fn();
let mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");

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

import { DashboardClient } from "@/components/dashboard/DashboardClient";
import { DashboardMobileInsightsCard } from "@/components/dashboard/DashboardMobileInsightsCard";
import { AppShell, type ShellGroupSummary } from "@/components/shell";
import {
  computeExpensesKpiSummary,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
} from "@/services/expenses/ledger";

const SHELL_GROUPS: ShellGroupSummary[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    activeSplitCount: 2,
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
      { id: "u-marcus", name: "Marcus Vance" },
    ],
  },
];

function makeInitialGroups(roleForApt4b: "ADMIN" | "MEMBER" = "ADMIN"): ExpenseGroupInfo[] {
  return [
    {
      id: "grp-apt4b",
      name: "Apt 4B Roommates",
      slug: "apt-4b",
      status: "ACTIVE",
      baseCurrency: "USD",
      defaultSplitMode: "EQUAL",
      simplifyDebts: true,
      operationalBudgetCents: 300000,
      billingCycleAnchorDay: 1,
      currentUserRole: roleForApt4b,
      currentUserStatus: "ACTIVE",
      members: [
        { userId: "u-alex", name: "Alex Rivera", status: "ACTIVE", instantSettlementTag: "@alex" },
        { userId: "u-elena", name: "Elena Rostova", status: "ACTIVE", instantSettlementTag: "@elena" },
        { userId: "u-marcus", name: "Marcus Vance", status: "ACTIVE", instantSettlementTag: "@marcus" },
      ],
    },
    {
      id: "grp-tahoe",
      name: "Tahoe Ski Trip",
      slug: "tahoe-ski",
      status: "ACTIVE",
      baseCurrency: "USD",
      defaultSplitMode: "EQUAL",
      simplifyDebts: true,
      operationalBudgetCents: null,
      billingCycleAnchorDay: 1,
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
      members: [
        { userId: "u-alex", name: "Alex Rivera", status: "ACTIVE", instantSettlementTag: "@alex" },
        { userId: "u-elena", name: "Elena Rostova", status: "ACTIVE", instantSettlementTag: "@elena" },
        { userId: "u-marcus", name: "Marcus Vance", status: "ACTIVE", instantSettlementTag: "@marcus" },
      ],
    },
  ];
}

// In Apt 4B:
// 1. Alex pays $60.00 split 3 ways (Elena owes Alex $20, Marcus owes Alex $20)
// 2. Marcus pays $90.00 split 3 ways (Alex owes Marcus $30, Elena owes Marcus $30)
// Net balances in Apt 4B:
//   Alex = +60 - 20 - 30 = +$10.00
//   Marcus = +90 - 20 - 30 = +$40.00
//   Elena = -20 - 30 = -$50.00
// Simplified (true): Elena -> Marcus $40.00, Elena -> Alex $10.00 (2 edges)
// Direct (false): Marcus -> Alex -$10.00? No: Alex paid $20 for Marcus, Marcus paid $30 for Alex => Alex -> Marcus $10.00!
//   plus Elena -> Alex $20.00, Elena -> Marcus $30.00 (3 edges!)
//
// In Tahoe Ski Trip:
// 3. Elena pays $40.00 split 2 ways with Alex (Alex owes Elena $20.00)
const SAMPLE_EXPENSES: ExpenseLedgerRecord[] = [
  {
    id: "exp-1",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-alex",
    paidBy: "u-alex",
    payerName: "Alex Rivera",
    description: "Groceries",
    category: "Groceries & Food",
    expenseDate: "2026-11-10T12:00:00.000Z",
    amountCents: 6000,
    currency: "USD",
    originalAmountCents: null,
    originalCurrency: null,
    exchangeRate: null,
    exchangeRateSource: null,
    splitMethod: "EQUAL",
    splitBreakdown: [
      { user_id: "u-alex", share_cents: 2000 },
      { user_id: "u-elena", share_cents: 2000 },
      { user_id: "u-marcus", share_cents: 2000 },
    ],
    receiptUrl: null,
    isRecurringGenerated: false,
    recurringRuleId: null,
    adjustmentForExpenseId: null,
    isLocked: false,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  },
  {
    id: "exp-2",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-marcus",
    paidBy: "u-marcus",
    payerName: "Marcus Vance",
    description: "Electric & Gas",
    category: "Utilities",
    expenseDate: "2026-11-12T12:00:00.000Z",
    amountCents: 9000,
    currency: "USD",
    originalAmountCents: null,
    originalCurrency: null,
    exchangeRate: null,
    exchangeRateSource: null,
    splitMethod: "EQUAL",
    splitBreakdown: [
      { user_id: "u-alex", share_cents: 3000 },
      { user_id: "u-elena", share_cents: 3000 },
      { user_id: "u-marcus", share_cents: 3000 },
    ],
    receiptUrl: null,
    isRecurringGenerated: false,
    recurringRuleId: null,
    adjustmentForExpenseId: null,
    isLocked: false,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  },
  {
    id: "exp-3",
    groupId: "grp-tahoe",
    groupName: "Tahoe Ski Trip",
    groupBaseCurrency: "USD",
    groupBillingAnchorDay: 1,
    createdBy: "u-elena",
    paidBy: "u-elena",
    payerName: "Elena Rostova",
    description: "Ski Gear Rental",
    category: "Entertainment",
    expenseDate: "2026-11-15T12:00:00.000Z",
    amountCents: 4000,
    currency: "USD",
    originalAmountCents: null,
    originalCurrency: null,
    exchangeRate: null,
    exchangeRateSource: null,
    splitMethod: "EQUAL",
    splitBreakdown: [
      { user_id: "u-alex", share_cents: 2000 },
      { user_id: "u-elena", share_cents: 2000 },
    ],
    receiptUrl: null,
    isRecurringGenerated: false,
    recurringRuleId: null,
    adjustmentForExpenseId: null,
    isLocked: false,
    isCycleClosed: false,
    isSettledByWatermark: false,
    isSettledForUser: false,
  },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
  refreshMock.mockReset();
  replaceMock.mockReset();
  pushMock.mockReset();
});

describe("Dashboard Peer Balances (Always-On Per-Group Simplification)", () => {
  it("keeps per-group debt simplification always-on and omits the legacy Simplify switch", async () => {
    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={makeInitialGroups("ADMIN")}
          initialSettlements={[]}
          initialBillingCycles={[]}
        />
      </AppShell>,
    );

    const peerCard = screen.getByTestId("peer-balances-card");
    expect(
      within(peerCard).queryByRole("switch", { name: /Simplify/i }),
    ).not.toBeInTheDocument();

    // Always-on simplified mode: Elena -> Alex (+$10.00) and Elena -> Marcus ($40.00)
    expect(
      within(peerCard).getByTestId("peer-balance-amount-u-elena-u-alex"),
    ).toHaveTextContent("+$10.00");
    expect(
      within(peerCard).getByTestId("peer-balance-amount-u-elena-u-marcus"),
    ).toHaveTextContent("$40.00");
    expect(
      within(peerCard).queryByTestId("peer-balance-amount-u-alex-u-marcus"),
    ).not.toBeInTheDocument();

    const netFooter = screen.getByTestId("overall-net-settlement");
    expect(netFooter).toHaveTextContent("+$10.00 in your favor");
  });

  it("isolates balances strictly per group_id in All Groups view without cross-group netting", async () => {
    mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={makeInitialGroups("ADMIN")}
          initialSettlements={[]}
          initialBillingCycles={[]}
        />
      </AppShell>,
    );

    const peerCard = screen.getByTestId("peer-balances-card");
    expect(within(peerCard).queryByRole("switch")).not.toBeInTheDocument();

    const aptGroupBox = screen.getByTestId("peer-balance-group-grp-apt4b");
    const tahoeGroupBox = screen.getByTestId("peer-balance-group-grp-tahoe");

    // Apt 4B: Elena owes Alex +$10.00
    expect(
      within(aptGroupBox).getByTestId("peer-balance-amount-u-elena-u-alex"),
    ).toHaveTextContent("+$10.00");

    // Apt 4B positive balance shows Remind (no Settle now)
    expect(
      within(aptGroupBox).getByRole("button", { name: /Remind/i }),
    ).toBeInTheDocument();
    expect(
      within(aptGroupBox).queryByRole("button", { name: "Settle now" }),
    ).not.toBeInTheDocument();

    // Tahoe: Alex owes Elena -$20.00 (never netted with Apt 4B's +$10.00!) and shows Settle now
    expect(
      within(tahoeGroupBox).getByTestId("peer-balance-amount-u-alex-u-elena"),
    ).toHaveTextContent("-$20.00");
    expect(
      within(tahoeGroupBox).getByRole("button", { name: "Settle now" }),
    ).toBeInTheDocument();

    // Net summary across groups is +10 - 20 = -$10.00
    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "-$10.00 net you owe",
    );
  });

  it("opens RecordSettlementModal from Peer Balances and updates balances immediately on settlement", async () => {
    mockSearchParams = new URLSearchParams("group=grp-tahoe&cycle=2026-11");
    const user = userEvent.setup();
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          ok: true,
          settlement: {
            id: "set-new",
            group_id: "grp-tahoe",
            payer_id: "u-alex",
            recipient_id: "u-elena",
            amount_cents: 2000,
            currency: "USD",
            payment_rail: "VENMO",
            settled_at: "2026-11-16T12:00:00.000Z",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={makeInitialGroups("ADMIN")}
          initialSettlements={[]}
          initialBillingCycles={[]}
        />
      </AppShell>,
    );

    const peerCard = screen.getByTestId("peer-balances-card");
    await user.click(within(peerCard).getByRole("button", { name: "Settle now" }));

    const dialog = screen.getByRole("dialog", { name: "Record Settlement" });
    await user.click(within(dialog).getByRole("button", { name: /Mark as Settled/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog", { name: "Record Settlement" })).not.toBeInTheDocument();
    });

    expect(peerCard).toHaveTextContent("No open peer transfers in Tahoe Ski Trip.");
    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "$0.00 net balance",
    );
  });

  it("renders third-party peer transfers with arrow and min-w-0 truncate on both sides", () => {
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
    const thirdPartyGroups: ExpenseGroupInfo[] = [
      {
        ...makeInitialGroups("ADMIN")[0],
        members: [
          { userId: "u-alex", name: "Alex Rivera", status: "ACTIVE", instantSettlementTag: "@alex" },
          { userId: "u-sarah", name: "Sarah Longname-Tester", status: "ACTIVE", instantSettlementTag: "@sarah" },
          { userId: "u-max", name: "Maximilian Von Longname", status: "ACTIVE", instantSettlementTag: "@max" },
        ],
      },
    ];
    const thirdPartyExpenses: ExpenseLedgerRecord[] = [
      {
        ...SAMPLE_EXPENSES[0],
        id: "exp-tp-1",
        paidBy: "u-max",
        payerName: "Maximilian Von Longname",
        amountCents: 6000,
        splitBreakdown: [
          { user_id: "u-sarah", share_cents: 3000 },
          { user_id: "u-max", share_cents: 3000 },
        ],
      },
    ];

    render(
      <AppShell
        groups={[SHELL_GROUPS[0]]}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={thirdPartyExpenses}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={thirdPartyGroups}
          initialSettlements={[]}
          initialBillingCycles={[]}
        />
      </AppShell>,
    );

    const row = screen.getByTestId("peer-balance-row-grp-apt4b-u-sarah-u-max");
    const payerSpan = within(row).getByText("Sarah Longname-Tester");
    const recipientSpan = within(row).getByText("Maximilian Von Longname");
    expect(payerSpan).toHaveAttribute("title", "Sarah Longname-Tester");
    expect(recipientSpan).toHaveAttribute("title", "Maximilian Von Longname");
    expect(payerSpan).toHaveClass("min-w-0", "truncate");
    expect(recipientSpan).toHaveClass("min-w-0", "truncate");
    expect(row).toHaveTextContent("→");
  });

  it("displays full tabular-nums monetary figures without truncation and stacks mobile action rows cleanly", () => {
    mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
      >
        <DashboardClient
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={makeInitialGroups("ADMIN")}
          initialSettlements={[
            {
              id: "set-pending-1",
              groupId: "grp-apt4b",
              payerId: "u-elena",
              recipientId: "u-alex",
              amountCents: 2500,
              currency: "USD",
              status: "PENDING_CONFIRMATION",
              settledAt: "2026-11-16T12:00:00.000Z",
            },
          ]}
          initialBillingCycles={[]}
        />
      </AppShell>,
    );

    const owedRow = screen.getByTestId("peer-balance-row-grp-apt4b-u-elena-u-alex");
    expect(owedRow).toHaveClass("flex-col", "sm:flex-row");

    const owedAmount = within(owedRow).getByTestId("peer-balance-amount-u-elena-u-alex");
    expect(owedAmount).toHaveTextContent("+$10.00");
    expect(owedAmount).toHaveClass("tabular-nums", "whitespace-nowrap", "shrink-0");
    expect(owedAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(owedAmount.parentElement).not.toHaveClass("truncate", "text-ellipsis");

    const remindBtn = within(owedRow).getByRole("button", { name: /Remind Elena Rostova/i });
    const settleBtn = within(owedRow).getByRole("button", { name: "Settle" });
    expect(remindBtn).toHaveClass("h-9", "sm:h-8", "whitespace-nowrap");
    expect(settleBtn).toHaveClass("h-9", "sm:h-8", "whitespace-nowrap");

    const oweRow = screen.getByTestId("peer-balance-row-grp-tahoe-u-alex-u-elena");
    expect(oweRow).toHaveClass("flex-col", "sm:flex-row");
    const oweAmount = within(oweRow).getByTestId("peer-balance-amount-u-alex-u-elena");
    expect(oweAmount).toHaveTextContent("-$20.00");
    expect(oweAmount).toHaveClass("tabular-nums", "whitespace-nowrap", "shrink-0");
    expect(oweAmount).not.toHaveClass("truncate", "text-ellipsis");

    const pendingRow = screen.getByTestId("pending-settlement-row-set-pending-1");
    expect(pendingRow).toHaveClass("flex-col", "sm:flex-row");
    const pendingAmount = within(pendingRow).getByText("$25.00");
    expect(pendingAmount).toHaveClass("tabular-nums", "whitespace-nowrap", "shrink-0");
    expect(pendingAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(pendingAmount.parentElement).not.toHaveClass("truncate", "text-ellipsis");
  });

  it("renders DashboardMobileInsightsCard on 375x812 with unobstructed tabular-nums amounts, h-9 action buttons, and both mobile tour targets", () => {
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 375,
    });
    Object.defineProperty(window, "innerHeight", {
      writable: true,
      configurable: true,
      value: 812,
    });

    const groups = makeInitialGroups("ADMIN");
    const kpi = computeExpensesKpiSummary({
      expenses: SAMPLE_EXPENSES,
      groups,
      settlements: [],
      activeGroupId: "all",
      cycleSlug: "2026-11",
      currentUserId: "u-alex",
      userBaseCurrency: "USD",
      personalShareCapCents: null,
      fxRates: undefined,
    });

    render(
      <DashboardMobileInsightsCard
        isDesktop={false}
        currentUserId="u-alex"
        scopedGroups={groups}
        debtsByGroup={[
          {
            group: groups[0],
            edges: [
              {
                groupId: "grp-apt4b",
                groupName: "Apt 4B Roommates",
                payerId: "u-elena",
                payerName: "Elena Rostova",
                recipientId: "u-alex",
                recipientName: "Alex Rivera",
                recipientInstantTag: null,
                amountCents: 123456,
                currency: "USD",
              },
            ],
          },
          {
            group: groups[1],
            edges: [
              {
                groupId: "grp-tahoe",
                groupName: "Tahoe Ski Trip",
                payerId: "u-alex",
                payerName: "Alex Rivera",
                recipientId: "u-elena",
                recipientName: "Elena Rostova",
                recipientInstantTag: null,
                amountCents: 2000,
                currency: "USD",
              },
            ],
          },
        ]}
        kpi={kpi}
        cycleLabel="November 2026"
        cycleRangePill="Cycle: Nov 1-30"
        initialReminderCooldowns={[]}
        pendingSettlements={[
          {
            id: "set-mobile-pending-1",
            groupId: "grp-apt4b",
            payerId: "u-elena",
            recipientId: "u-alex",
            amountCents: 2500,
            currency: "USD",
            status: "PENDING_CONFIRMATION",
            settledAt: "2026-11-16T12:00:00.000Z",
          },
        ]}
        onSettleEdge={vi.fn()}
        onPushToast={vi.fn()}
        onRefresh={vi.fn()}
        buildNavHref={(path) => path}
      />,
    );

    const mobileCard = screen.getByTestId("peer-balances-card");
    expect(mobileCard).toHaveAttribute("data-tour", "peer-balances");

    const categoriesTab = screen.getByRole("tab", { name: /Categories/i });
    expect(categoriesTab).toHaveAttribute("data-tour", "category-breakdown");

    const owedRow = screen.getByTestId("mobile-peer-balance-row-grp-apt4b-u-elena-u-alex");
    expect(owedRow).toHaveClass("flex-col");

    const owedAmount = within(owedRow).getByTestId("mobile-peer-balance-amount-u-elena-u-alex");
    expect(owedAmount).toHaveTextContent("+$1,234.56");
    expect(owedAmount).toHaveClass("tabular-nums", "whitespace-nowrap", "shrink-0");
    expect(owedAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(owedAmount.parentElement).not.toHaveClass("truncate", "text-ellipsis");

    const remindBtn = within(owedRow).getByRole("button", { name: /Remind Elena Rostova/i });
    const recordBtn = within(owedRow).getByRole("button", { name: /Record/i });
    expect(remindBtn).toHaveClass("h-9", "whitespace-nowrap");
    expect(recordBtn).toHaveClass("h-9", "whitespace-nowrap");

    const oweRow = screen.getByTestId("mobile-peer-balance-row-grp-tahoe-u-alex-u-elena");
    expect(oweRow).toHaveClass("flex-col");
    const oweAmount = within(oweRow).getByTestId("mobile-peer-balance-amount-u-alex-u-elena");
    expect(oweAmount).toHaveTextContent("-$20.00");
    expect(oweAmount).toHaveClass("tabular-nums", "whitespace-nowrap", "shrink-0");
    expect(oweAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(within(oweRow).getByRole("button", { name: /Settle/i })).toHaveClass(
      "h-9",
      "whitespace-nowrap",
    );

    const pendingRow = screen.getByTestId("mobile-pending-settlement-row-set-mobile-pending-1");
    expect(pendingRow).toHaveClass("flex-col");
    const pendingAmount = within(pendingRow).getByText("$25.00");
    expect(pendingAmount).toHaveClass("tabular-nums", "whitespace-nowrap", "shrink-0");
    expect(pendingAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(pendingAmount.parentElement).not.toHaveClass("truncate", "text-ellipsis");
  });
});
