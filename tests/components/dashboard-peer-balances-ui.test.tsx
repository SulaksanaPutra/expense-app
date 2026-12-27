// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import { renderWithQuery as render } from "../helpers/query-wrapper";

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

import { DashboardClient } from "@/app/(app)/dashboard/components/dashboard-client";
import { DashboardMobileInsightsCard } from "@/app/(app)/dashboard/components/dashboard-mobile-insights-card";
import { AppShell } from "@/components/shell/app-shell";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import type { UserResource } from "@/dto/users";
import type { DashboardClientProps } from "@/app/(app)/dashboard/components/dashboard-client";
import type { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";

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
  "u-sarah": {
    id: "u-sarah",
    fullName: "Sarah Longname-Tester",
    email: "sarah@example.com",
    avatarUrl: null,
  },
  "u-max": {
    id: "u-max",
    fullName: "Maximilian Von Longname",
    email: "max@example.com",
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
    activeSplitCount: 2,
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
      { id: "u-marcus", fullName: "Marcus Vance" },
    ],
  },
];

function makeInitialGroups(
  roleForApt4b: "ADMIN" | "MEMBER" = "ADMIN",
): NonNullable<DashboardClientProps["initialGroups"]>[number][] {
  return [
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
      currentUserRole: roleForApt4b,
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
      operationalBudgetCents: null,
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
  ];
}

const SAMPLE_EXPENSES: ExpenseResource[] = [
  {
    id: "exp-1",
    groupId: "grp-apt4b",
    createdBy: "u-alex",
    paidBy: "u-alex",
    payer: USERS["u-alex"],
    description: "Groceries",
    category: "Groceries & Food",
    expenseDate: "2026-11-10T12:00:00.000Z",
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
    createdAt: "2026-11-10T12:00:00.000Z",
    updatedAt: "2026-11-10T12:00:00.000Z",
  },
  {
    id: "exp-2",
    groupId: "grp-apt4b",
    createdBy: "u-marcus",
    paidBy: "u-marcus",
    payer: USERS["u-marcus"],
    description: "Electric & Gas",
    category: "Utilities",
    expenseDate: "2026-11-12T12:00:00.000Z",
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
    createdAt: "2026-11-12T12:00:00.000Z",
    updatedAt: "2026-11-12T12:00:00.000Z",
  },
  {
    id: "exp-3",
    groupId: "grp-tahoe",
    createdBy: "u-elena",
    paidBy: "u-elena",
    payer: USERS["u-elena"],
    description: "Ski Gear Rental",
    category: "Entertainment",
    expenseDate: "2026-11-15T12:00:00.000Z",
    amountCents: 4000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 2000 },
      { userId: "u-elena", shareCents: 2000 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-11-15T12:00:00.000Z",
    updatedAt: "2026-11-15T12:00:00.000Z",
  },
];

const APT_DEBTS: GroupDebtResource[] = [
  {
    id: "debt-apt-1",
    groupId: "grp-apt4b",
    payerId: "u-elena",
    payer: USERS["u-elena"],
    recipientId: "u-alex",
    recipient: USERS["u-alex"],
    amountCents: 1000,
    currency: "USD",
    updatedAt: "2026-11-16T12:00:00.000Z",
  },
  {
    id: "debt-apt-2",
    groupId: "grp-apt4b",
    payerId: "u-elena",
    payer: USERS["u-elena"],
    recipientId: "u-marcus",
    recipient: USERS["u-marcus"],
    amountCents: 4000,
    currency: "USD",
    updatedAt: "2026-11-16T12:00:00.000Z",
  },
];

const TAHOE_DEBTS: GroupDebtResource[] = [
  {
    id: "debt-tahoe-1",
    groupId: "grp-tahoe",
    payerId: "u-alex",
    payer: USERS["u-alex"],
    recipientId: "u-elena",
    recipient: USERS["u-elena"],
    amountCents: 2000,
    currency: "USD",
    updatedAt: "2026-11-16T12:00:00.000Z",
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
    const groups = makeInitialGroups("ADMIN");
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
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={groups}
          initialDebts={APT_DEBTS}
        />
      </AppShell>,
    );

    const peerCard = screen.getByTestId("peer-balances-card");
    expect(
      within(peerCard).queryByRole("switch", { name: /Simplify/i }),
    ).not.toBeInTheDocument();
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
    const groups = makeInitialGroups("ADMIN");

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
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={groups}
          initialDebts={[...APT_DEBTS, ...TAHOE_DEBTS]}
        />
      </AppShell>,
    );

    const peerCard = screen.getByTestId("peer-balances-card");
    expect(within(peerCard).queryByRole("switch")).not.toBeInTheDocument();

    const aptGroupBox = screen.getByTestId("peer-balance-group-grp-apt4b");
    const tahoeGroupBox = screen.getByTestId("peer-balance-group-grp-tahoe");

    expect(
      within(aptGroupBox).getByTestId("peer-balance-amount-u-elena-u-alex"),
    ).toHaveTextContent("+$10.00");
    expect(
      within(aptGroupBox).getByRole("button", { name: /Remind/i }),
    ).toBeInTheDocument();
    expect(
      within(aptGroupBox).queryByRole("button", { name: "Settle now" }),
    ).not.toBeInTheDocument();

    expect(
      within(tahoeGroupBox).getByTestId("peer-balance-amount-u-alex-u-elena"),
    ).toHaveTextContent("-$20.00");
    expect(
      within(tahoeGroupBox).getByRole("button", { name: "Settle now" }),
    ).toBeInTheDocument();

    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "-$10.00 net you owe",
    );
  });

  it("opens RecordSettlementModal from Peer Balances and updates balances immediately on settlement", async () => {
    mockSearchParams = new URLSearchParams("group=grp-tahoe&cycle=2026-11");
    const user = userEvent.setup();
    const groups = makeInitialGroups("ADMIN");
    const newSettlement: SettlementResource = {
      id: "set-new",
      groupId: "grp-tahoe",
      payerId: "u-alex",
      payer: USERS["u-alex"],
      recipientId: "u-elena",
      recipient: USERS["u-elena"],
      amountCents: 2000,
      currency: "USD",
      paymentRail: "VENMO",
      settlementHandleId: null,
      status: "CONFIRMED",
      confirmedBy: "u-elena",
      confirmedAt: "2026-11-16T12:00:00.000Z",
      settledAt: "2026-11-16T12:00:00.000Z",
    };

    let settled = false;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const path = new URL(url, "http://localhost").pathname;
      const method = (init?.method ?? "GET").toUpperCase();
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
      if (path === "/api/settlements") {
        if (method === "POST") {
          settled = true;
          return new Response(JSON.stringify({ data: newSettlement }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          });
        }
        return new Response(
          JSON.stringify({ data: settled ? [newSettlement] : [] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (path.endsWith("/debts")) {
        return new Response(
          JSON.stringify({ data: settled ? [] : TAHOE_DEBTS }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return emptyCollectionResponse();
    });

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
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={groups}
          initialDebts={TAHOE_DEBTS}
        />
      </AppShell>,
    );

    const peerCard = screen.getByTestId("peer-balances-card");
    await user.click(
      within(peerCard).getByRole("button", { name: "Settle now" }),
    );

    const dialog = screen.getByRole("dialog", { name: "Record Settlement" });
    await user.click(
      within(dialog).getByRole("button", { name: /Mark as Settled/i }),
    );

    await waitFor(() => {
      expect(
        screen.queryByRole("dialog", { name: "Record Settlement" }),
      ).not.toBeInTheDocument();
    });

    await waitFor(() => {
      expect(peerCard).toHaveTextContent(
        "No open peer transfers in Tahoe Ski Trip.",
      );
    });
    expect(screen.getByTestId("overall-net-settlement")).toHaveTextContent(
      "$0.00 net balance",
    );
  });

  it("renders third-party peer transfers with arrow and min-w-0 truncate on both sides", () => {
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
    const thirdPartyGroups: NonNullable<
      DashboardClientProps["initialGroups"]
    >[number][] = [
      {
        ...makeInitialGroups("ADMIN")[0],
        members: [
          { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
          {
            userId: "u-sarah",
            fullName: "Sarah Longname-Tester",
            status: "ACTIVE",
          },
          {
            userId: "u-max",
            fullName: "Maximilian Von Longname",
            status: "ACTIVE",
          },
        ],
      },
    ];
    const thirdPartyDebts: GroupDebtResource[] = [
      {
        id: "debt-tp-1",
        groupId: "grp-apt4b",
        payerId: "u-sarah",
        payer: USERS["u-sarah"],
        recipientId: "u-max",
        recipient: USERS["u-max"],
        amountCents: 3000,
        currency: "USD",
        updatedAt: "2026-11-16T12:00:00.000Z",
      },
    ];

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
          initialExpenses={[]}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={thirdPartyGroups}
          initialDebts={thirdPartyDebts}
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
    const groups = makeInitialGroups("ADMIN");
    const pendingSettlements: SettlementResource[] = [
      {
        id: "set-pending-1",
        groupId: "grp-apt4b",
        payerId: "u-elena",
        payer: USERS["u-elena"],
        recipientId: "u-alex",
        recipient: USERS["u-alex"],
        amountCents: 2500,
        currency: "USD",
        paymentRail: "VENMO",
        settlementHandleId: null,
        status: "PENDING_CONFIRMATION",
        confirmedBy: null,
        confirmedAt: null,
        settledAt: "2026-11-16T12:00:00.000Z",
      },
    ];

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
          initialExpenses={SAMPLE_EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={groups}
          initialDebts={[...APT_DEBTS, ...TAHOE_DEBTS]}
          initialSettlements={pendingSettlements}
        />
      </AppShell>,
    );

    const owedRow = screen.getByTestId(
      "peer-balance-row-grp-apt4b-u-elena-u-alex",
    );
    expect(owedRow).toHaveClass("flex-col", "sm:flex-row");

    const owedAmount = within(owedRow).getByTestId(
      "peer-balance-amount-u-elena-u-alex",
    );
    expect(owedAmount).toHaveTextContent("+$10.00");
    expect(owedAmount).toHaveClass(
      "tabular-nums",
      "whitespace-nowrap",
      "shrink-0",
    );
    expect(owedAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(owedAmount.parentElement).not.toHaveClass(
      "truncate",
      "text-ellipsis",
    );

    const remindBtn = within(owedRow).getByRole("button", {
      name: /Remind Elena Rostova/i,
    });
    const settleBtn = within(owedRow).getByRole("button", { name: "Settle" });
    expect(remindBtn).toHaveClass("h-11", "sm:h-8", "whitespace-nowrap");
    expect(settleBtn).toHaveClass("h-11", "sm:h-8", "whitespace-nowrap");

    const oweRow = screen.getByTestId(
      "peer-balance-row-grp-tahoe-u-alex-u-elena",
    );
    expect(oweRow).toHaveClass("flex-col", "sm:flex-row");
    const oweAmount = within(oweRow).getByTestId(
      "peer-balance-amount-u-alex-u-elena",
    );
    expect(oweAmount).toHaveTextContent("-$20.00");
    expect(oweAmount).toHaveClass(
      "tabular-nums",
      "whitespace-nowrap",
      "shrink-0",
    );
    expect(oweAmount).not.toHaveClass("truncate", "text-ellipsis");

    const pendingRow = screen.getByTestId(
      "pending-settlement-row-set-pending-1",
    );
    expect(pendingRow).toHaveClass("flex-col", "sm:flex-row");
    const pendingAmount = within(pendingRow).getByText("$25.00");
    expect(pendingAmount).toHaveClass(
      "tabular-nums",
      "whitespace-nowrap",
      "shrink-0",
    );
    expect(pendingAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(pendingAmount.parentElement).not.toHaveClass(
      "truncate",
      "text-ellipsis",
    );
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
    const kpi: ReturnType<typeof computeDashboardKpiSummary> = {
      totalGroupExpensesCents: 19000,
      previousCycleExpensesCents: 0,
      momDeltaPercent: null,
      transactionCount: 3,
      activeMemberCount: 3,
      personalShareCents: 7000,
      personalShareOfTotalPercent: 36.8,
      personalShareCapCents: null,
      personalCapPercent: null,
      unsettledTotalCents: 143456,
      pendingItemsCount: 2,
      pendingPeerCount: 2,
      youOweCount: 1,
      youOwePeerCount: 1,
      youOweCents: 2000,
      owedToYouCount: 1,
      owedToYouCents: 123456,
      netSettlementCents: 121456,
      operationalBudgetCents: 300000,
      budgetUtilizationPercent: 6.3,
      displayCurrency: "USD",
      hasMixedCurrencies: false,
      isFxRolledUp: false,
      nextSettlementDateIso: "2026-12-01T00:00:00.000Z",
      nextSettlementDateLabel: "Dec 1, 2026",
      categoryTotals: [
        {
          category: "Groceries & Food",
          amountCents: 6000,
          transactionCount: 1,
        },
      ],
    };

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
                id: "debt-m-1",
                groupId: "grp-apt4b",
                payerId: "u-elena",
                payer: USERS["u-elena"],
                recipientId: "u-alex",
                recipient: USERS["u-alex"],
                amountCents: 123456,
                currency: "USD",
                updatedAt: "2026-11-16T12:00:00.000Z",
              },
            ],
          },
          {
            group: groups[1],
            edges: [
              {
                id: "debt-m-2",
                groupId: "grp-tahoe",
                payerId: "u-alex",
                payer: USERS["u-alex"],
                recipientId: "u-elena",
                recipient: USERS["u-elena"],
                amountCents: 2000,
                currency: "USD",
                updatedAt: "2026-11-16T12:00:00.000Z",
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
            payer: USERS["u-elena"],
            recipientId: "u-alex",
            recipient: USERS["u-alex"],
            amountCents: 2500,
            currency: "USD",
            paymentRail: "VENMO",
            settlementHandleId: null,
            status: "PENDING_CONFIRMATION",
            confirmedBy: null,
            confirmedAt: null,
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

    const owedRow = screen.getByTestId(
      "mobile-peer-balance-row-grp-apt4b-u-elena-u-alex",
    );
    expect(owedRow).toHaveClass("flex-col");

    const owedAmount = within(owedRow).getByTestId(
      "mobile-peer-balance-amount-u-elena-u-alex",
    );
    expect(owedAmount).toHaveTextContent("+$1,234.56");
    expect(owedAmount).toHaveClass(
      "tabular-nums",
      "whitespace-nowrap",
      "shrink-0",
    );
    expect(owedAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(owedAmount.parentElement).not.toHaveClass(
      "truncate",
      "text-ellipsis",
    );

    const remindBtn = within(owedRow).getByRole("button", {
      name: /Remind Elena Rostova/i,
    });
    const recordBtn = within(owedRow).getByRole("button", { name: /Record/i });
    expect(remindBtn).toHaveClass("h-11", "sm:h-9", "whitespace-nowrap");
    expect(recordBtn).toHaveClass("h-11", "sm:h-9", "whitespace-nowrap");

    const oweRow = screen.getByTestId(
      "mobile-peer-balance-row-grp-tahoe-u-alex-u-elena",
    );
    expect(oweRow).toHaveClass("flex-col");
    const oweAmount = within(oweRow).getByTestId(
      "mobile-peer-balance-amount-u-alex-u-elena",
    );
    expect(oweAmount).toHaveTextContent("-$20.00");
    expect(oweAmount).toHaveClass(
      "tabular-nums",
      "whitespace-nowrap",
      "shrink-0",
    );
    expect(oweAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(within(oweRow).getByRole("button", { name: /Settle/i })).toHaveClass(
      "h-11",
      "sm:h-9",
      "whitespace-nowrap",
    );

    const pendingRow = screen.getByTestId(
      "mobile-pending-settlement-row-set-mobile-pending-1",
    );
    expect(pendingRow).toHaveClass("flex-col");
    const pendingAmount = within(pendingRow).getByText("$25.00");
    expect(pendingAmount).toHaveClass(
      "tabular-nums",
      "whitespace-nowrap",
      "shrink-0",
    );
    expect(pendingAmount).not.toHaveClass("truncate", "text-ellipsis");
    expect(pendingAmount.parentElement).not.toHaveClass(
      "truncate",
      "text-ellipsis",
    );
  });
});
