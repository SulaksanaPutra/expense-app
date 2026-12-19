// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const replaceMock = vi.fn();
const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockPathname = "/expenses";
let mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
    push: pushMock,
    refresh: refreshMock,
    prefetch: vi.fn(),
  }),
  usePathname: () => mockPathname,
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

import { AppShell, type AppShellProps } from "@/components/shell/app-shell";
import { ExpensesClient } from "@/app/(app)/expenses/components/expenses-client";
import type { ExpenseResource } from "@/dto/expenses";
import type { UserResource } from "@/dto/users";
import type { ShellUserResource } from "@/dto/shell";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";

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
};

function makeEmptyKpiSummary(
  displayCurrency: string,
): ReturnType<typeof computeExpensesKpiSummary> {
  return {
    totalGroupExpensesCents: 0,
    previousCycleExpensesCents: 0,
    momDeltaPercent: null,
    transactionCount: 0,
    activeMemberCount: 0,
    personalShareCents: 0,
    personalShareOfTotalPercent: 0,
    personalShareCapCents: null,
    personalCapPercent: null,
    unsettledTotalCents: 0,
    pendingItemsCount: 0,
    pendingPeerCount: 0,
    youOweCount: 0,
    youOwePeerCount: 0,
    youOweCents: 0,
    owedToYouCount: 0,
    owedToYouCents: 0,
    netSettlementCents: 0,
    operationalBudgetCents: null,
    budgetUtilizationPercent: null,
    displayCurrency,
    hasMixedCurrencies: false,
    isFxRolledUp: false,
    nextSettlementDateIso: "2026-12-01T00:00:00.000Z",
    nextSettlementDateLabel: "Dec 1, 2026",
    categoryTotals: [],
  };
}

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
      { id: "u-alex", fullName: "Alex Rivera", sharePercentage: 50 },
      { id: "u-elena", fullName: "Elena Rostova", sharePercentage: 50 },
    ],
  },
];

function makeExpenseGroup(
  role: "ADMIN" | "MEMBER",
): ExpensesClientProps["initialGroups"][number][] {
  return [
    {
      id: "grp-apt4b",
      name: "Apt 4B Roommates",
      slug: "apt-4b",
      status: "ACTIVE",
      baseCurrency: "USD",
      splitMode: "EQUAL",
      operationalBudgetCents: 200000,
      billingCycleAnchorDay: 1,
      currentUserRole: role,
      currentUserStatus: "ACTIVE",
      members: [
        {
          userId: "u-alex",
          fullName: "Alex Rivera",
          status: "ACTIVE",
        },
        {
          userId: "u-elena",
          fullName: "Elena Rostova",
          status: "ACTIVE",
        },
      ],
    },
  ];
}

const SAMPLE_EXPENSES: ExpenseResource[] = [
  {
    id: "exp-alex-unlocked",
    groupId: "grp-apt4b",
    createdBy: "u-alex",
    paidBy: "u-alex",
    payer: USERS["u-alex"],
    description: "Trader Joe's Groceries",
    category: "Groceries & Food",
    expenseDate: "2026-11-20T12:00:00.000Z",
    amountCents: 10000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 5000, percentage: 50 },
      { userId: "u-elena", shareCents: 5000, percentage: 50 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-11-20T12:00:00.000Z",
    updatedAt: "2026-11-20T12:00:00.000Z",
  },
  {
    id: "exp-elena-unlocked",
    groupId: "grp-apt4b",
    createdBy: "u-elena",
    paidBy: "u-elena",
    payer: USERS["u-elena"],
    description: "ConEd Electric Bill",
    category: "Utilities",
    expenseDate: "2026-11-18T12:00:00.000Z",
    amountCents: 8000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 4000, percentage: 50 },
      { userId: "u-elena", shareCents: 4000, percentage: 50 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-11-18T12:00:00.000Z",
    updatedAt: "2026-11-18T12:00:00.000Z",
  },
  {
    id: "exp-locked",
    groupId: "grp-apt4b",
    createdBy: "u-alex",
    paidBy: "u-alex",
    payer: USERS["u-alex"],
    description: "Settled Coffee Run",
    category: "Dining Out",
    expenseDate: "2026-11-10T12:00:00.000Z",
    amountCents: 2000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 1000, percentage: 50 },
      { userId: "u-elena", shareCents: 1000, percentage: 50 },
    ],
    receiptUrl: null,
    isLocked: true,
    createdAt: "2026-11-10T12:00:00.000Z",
    updatedAt: "2026-11-10T12:00:00.000Z",
  },
];

const SHELL_USER: ShellUserResource = {
  id: "u-alex",
  fullName: "Alex Rivera",
  email: "alex@example.com",
};

beforeEach(() => {
  mockPathname = "/expenses";
  mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Itemized Transactions Edit Mode (ExpenseRevision), Soft-Delete & Role Gates UI", () => {
  it(
    "enforces role & lock rules in row action menu: MEMBER only modifies own unlocked expense; locked hides Edit/Delete",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();

      render(
        <AppShell
          groups={SHELL_GROUPS}
          user={SHELL_USER}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={100000}
            initialGroups={makeExpenseGroup("MEMBER")}
            initialExpenses={SAMPLE_EXPENSES}
            initialSettlements={[]}
            initialBillingCycles={[]}
          />
        </AppShell>,
      );

      await user.click(
        screen.getByRole("button", {
          name: "Actions for Trader Joe's Groceries",
        }),
      );
      let menu = screen.getByRole("menu");
      expect(
        within(menu).getByRole("menuitem", { name: "Edit Expense" }),
      ).toBeInTheDocument();
      expect(
        within(menu).getByRole("menuitem", { name: "Delete Expense" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");

      await user.click(
        screen.getByRole("button", {
          name: "Actions for ConEd Electric Bill",
        }),
      );
      menu = screen.getByRole("menu");
      expect(
        within(menu).queryByRole("menuitem", { name: "Edit Expense" }),
      ).not.toBeInTheDocument();
      expect(
        within(menu).queryByRole("menuitem", { name: "Delete Expense" }),
      ).not.toBeInTheDocument();
      expect(
        within(menu).getByRole("menuitem", { name: "View Split Details" }),
      ).toBeInTheDocument();
      await user.keyboard("{Escape}");

      await user.click(
        screen.getByRole("button", {
          name: "Actions for Settled Coffee Run",
        }),
      );
      menu = screen.getByRole("menu");
      expect(
        within(menu).queryByRole("menuitem", { name: "Edit Expense" }),
      ).not.toBeInTheDocument();
      expect(
        within(menu).queryByRole("menuitem", { name: "Delete Expense" }),
      ).not.toBeInTheDocument();
    },
  );

  it(
    "allows ADMIN to edit another member's unlocked expense via AddEditExpenseModal (edit mode) and soft-delete via ConfirmDialog",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const updatedElenaExpense: ExpenseResource = {
        id: "exp-elena-unlocked",
        groupId: "grp-apt4b",
        createdBy: "u-elena",
        paidBy: "u-elena",
        payer: USERS["u-elena"],
        description: "ConEd Electric & Gas",
        category: "Utilities",
        expenseDate: "2026-11-18T12:00:00.000Z",
        amountCents: 12000,
        currency: "USD",
        splitMethod: "EQUAL",
        splitBreakdown: [
          { userId: "u-alex", shareCents: 6000, percentage: 50 },
          { userId: "u-elena", shareCents: 6000, percentage: 50 },
        ],
        receiptUrl: null,
        isLocked: false,
        createdAt: "2026-11-18T12:00:00.000Z",
        updatedAt: "2026-11-27T12:00:00.000Z",
      };
      let edited = false;
      let deleted = false;
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input, init) => {
          const url = String(input);
          const method = init?.method ?? "GET";

          if (
            url === "/api/expenses/exp-elena-unlocked" &&
            method === "PATCH"
          ) {
            edited = true;
            return new Response(
              JSON.stringify({
                data: updatedElenaExpense,
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }

          if (
            url.startsWith("/api/expenses/exp-alex-unlocked") &&
            method === "DELETE"
          ) {
            deleted = true;
            return new Response(
              JSON.stringify({
                data: {
                  expenseId: "exp-alex-unlocked",
                  deletedAt: "2026-11-27T12:00:00.000Z",
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }

          if (url.startsWith("/api/expenses?")) {
            const currentExpenses = deleted
              ? SAMPLE_EXPENSES.filter((e) => e.id !== "exp-alex-unlocked")
              : edited
                ? SAMPLE_EXPENSES.map((e) =>
                    e.id === "exp-elena-unlocked" ? updatedElenaExpense : e,
                  )
                : SAMPLE_EXPENSES;
            return new Response(
              JSON.stringify({
                data: currentExpenses,
                meta: { totalCount: currentExpenses.length },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (
            url.includes("/cycle-summaries") &&
            url.includes("cycleSlug=2026-11")
          ) {
            const totalCents = deleted ? 14000 : edited ? 24000 : 20000;
            const txCount = deleted ? 2 : 3;
            return new Response(
              JSON.stringify({
                data: [
                  {
                    id: "gcs-apt-nov",
                    groupId: "grp-apt4b",
                    billingCycleId: null,
                    cycleSlug: "2026-11",
                    currency: "USD",
                    totalExpensesCents: totalCents,
                    totalSettledCents: 0,
                    transactionCount: txCount,
                    categoryTotals: [
                      {
                        category: "Utilities",
                        amountCents: totalCents,
                        transactionCount: txCount,
                      },
                    ],
                    memberTotals: [
                      {
                        userId: "u-alex",
                        paidCents: 0,
                        shareCents: Math.floor(totalCents / 2),
                      },
                    ],
                    updatedAt: "2026-11-28T12:00:00.000Z",
                  },
                ],
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (
            url.includes("/cycle-summaries") ||
            url.includes("/balances") ||
            url.includes("/debts") ||
            url.startsWith("/api/settlements") ||
            url.startsWith("/api/billing-cycles")
          ) {
            return new Response(JSON.stringify({ data: [] }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            });
          }

          return new Response(
            JSON.stringify({ data: { notifications: [], hasChanges: false } }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        });

      render(
        <AppShell
          groups={SHELL_GROUPS}
          user={SHELL_USER}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={100000}
            initialGroups={makeExpenseGroup("ADMIN")}
            initialExpenses={SAMPLE_EXPENSES}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={{
              ...makeEmptyKpiSummary("USD"),
              totalGroupExpensesCents: 20000,
              transactionCount: 3,
            }}
          />
        </AppShell>,
      );

      const totalCard = screen.getByTestId("kpi-total-group-expenses");
      expect(within(totalCard).getByText("$200.00")).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", {
          name: "Actions for ConEd Electric Bill",
        }),
      );
      await user.click(
        within(screen.getByRole("menu")).getByRole("menuitem", {
          name: "Edit Expense",
        }),
      );

      const editDialog = screen.getByRole("dialog", { name: "Edit Expense" });
      const amountInput = within(editDialog).getByLabelText(/Amount/i);
      const descInput = within(editDialog).getByLabelText(/Description/i);
      expect(amountInput).toHaveValue("80.00");
      expect(descInput).toHaveValue("ConEd Electric Bill");

      await user.clear(amountInput);
      await user.type(amountInput, "120.00");
      await user.clear(descInput);
      await user.type(descInput, "ConEd Electric & Gas");

      const saveBtn = within(editDialog).getByRole("button", {
        name: /^Save Changes$/i,
      });
      await user.click(saveBtn);

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/expenses/exp-elena-unlocked",
          expect.objectContaining({ method: "PATCH" }),
        );
      });

      await waitFor(() => {
        expect(screen.getByText("ConEd Electric & Gas")).toBeInTheDocument();
        expect(within(totalCard).getByText("$240.00")).toBeInTheDocument();
      });

      await user.click(
        screen.getByRole("button", {
          name: "Actions for Trader Joe's Groceries",
        }),
      );
      await user.click(
        within(screen.getByRole("menu")).getByRole("menuitem", {
          name: "Delete Expense",
        }),
      );

      const confirmDialog = screen.getByRole("dialog", {
        name: "Delete Expense",
      });
      expect(confirmDialog).toHaveTextContent("Trader Joe's Groceries");
      await user.click(
        within(confirmDialog).getByRole("button", { name: "Delete Expense" }),
      );

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          expect.stringMatching(/^\/api\/expenses\/exp-alex-unlocked/),
          expect.objectContaining({ method: "DELETE" }),
        );
      });

      await waitFor(() => {
        expect(
          screen.queryByText("Trader Joe's Groceries"),
        ).not.toBeInTheDocument();
        expect(within(totalCard).getByText("$140.00")).toBeInTheDocument();
      });
    },
  );

  it(
    "displays unread share-shift notifications in TopBar bell and persists Mark all read",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );

      const initialNotifications: NonNullable<
        AppShellProps["initialNotifications"]
      >[number][] = [
        {
          id: "notif-rev-1",
          title: "Expense share updated",
          description:
            'Alex Rivera edited "ConEd Electric Bill": your share shifted from $40.00 to $60.00.',
          timestamp: "Nov 27, 12:00 PM",
          unread: true,
        },
      ];

      render(
        <AppShell
          groups={SHELL_GROUPS}
          user={SHELL_USER}
          initialCycle="2026-11"
          initialNotifications={initialNotifications}
        >
          <div>Expenses Shell</div>
        </AppShell>,
      );

      const bellBtn = screen.getByRole("button", {
        name: "Notifications (1 unread)",
      });
      await user.click(bellBtn);

      const region = screen.getByRole("region", { name: "Notifications" });
      expect(
        within(region).getByText("Expense share updated"),
      ).toBeInTheDocument();
      expect(
        within(region).getByText(/\$40\.00 to \$60\.00/),
      ).toBeInTheDocument();

      await user.click(
        within(region).getByRole("button", { name: "Mark all read" }),
      );

      expect(fetchMock).toHaveBeenCalledWith(
        "/api/notifications",
        expect.objectContaining({ method: "PATCH" }),
      );
      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeInTheDocument();
    },
  );

  it(
    "treats 404 responses on expense revisions and adjustments endpoints as clean empty states without metaError",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input) => {
          const url = String(input);
          if (
            url.includes("/api/expenses/exp-alex-unlocked/revisions") ||
            url.includes("/api/expenses/exp-alex-unlocked/adjustments")
          ) {
            return new Response(JSON.stringify({ error: "Not found" }), {
              status: 404,
              headers: { "Content-Type": "application/json" },
            });
          }
          if (url.startsWith("/api/expenses?")) {
            return new Response(
              JSON.stringify({
                data: SAMPLE_EXPENSES,
                meta: { totalCount: SAMPLE_EXPENSES.length },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        });

      render(
        <AppShell
          groups={SHELL_GROUPS}
          user={SHELL_USER}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={100000}
            initialGroups={makeExpenseGroup("ADMIN")}
            initialExpenses={SAMPLE_EXPENSES}
            initialSettlements={[]}
            initialBillingCycles={[]}
          />
        </AppShell>,
      );

      await user.click(
        screen.getByRole("button", {
          name: "Actions for Trader Joe's Groceries",
        }),
      );
      await user.click(
        within(screen.getByRole("menu")).getByRole("menuitem", {
          name: "View Split Details",
        }),
      );

      const dialog = screen.getByRole("dialog", {
        name: "Trader Joe's Groceries",
      });
      await waitFor(() => {
        expect(
          fetchMock.mock.calls.some(([input]) =>
            String(input).includes("/api/expenses/exp-alex-unlocked/revisions"),
          ),
        ).toBe(true);
        expect(
          fetchMock.mock.calls.some(([input]) =>
            String(input).includes(
              "/api/expenses/exp-alex-unlocked/adjustments",
            ),
          ),
        ).toBe(true);
      });
      await waitFor(() => {
        expect(within(dialog).queryByText(/Loading/i)).not.toBeInTheDocument();
      });
      expect(
        within(dialog).queryByText(/Unable to load/i),
      ).not.toBeInTheDocument();
    },
  );
});
