// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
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
let mockSearchParams = new URLSearchParams("cycle=2026-11");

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

import { AppShell } from "@/components/shell/app-shell";
import { ExpensesClient } from "@/app/(app)/expenses/components/expenses-client";
import {
  computeExpensesKpiSummary,
  matchesExpenseCategory,
} from "@/app/(app)/expenses/hooks/use-expenses-ledger";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { SettlementResource } from "@/dto/settlements";
import type { UserResource } from "@/dto/users";
import { ValidationDomainError } from "@/lib/errors";
import { resolveSplitBreakdown } from "@/lib/transform/expense-splits";
import type { ShellUserResource } from "@/dto/shell";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";
import type { ListExpensesRequest } from "@/dto/expenses";

const originalFetch = globalThis.fetch;
const originalAnchorClick = HTMLAnchorElement.prototype.click;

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
    activeSplitCount: 10,
    members: [
      { id: "u-alex", fullName: "Alex Rivera", sharePercentage: 50 },
      { id: "u-elena", fullName: "Elena Rostova", sharePercentage: 50 },
    ],
  },
];

const EXPENSE_GROUPS: ExpensesClientProps["initialGroups"][number][] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 200000,
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
    ],
  },
];

const SHELL_USER: ShellUserResource = {
  id: "u-alex",
  fullName: "Alex Rivera",
  email: "alex@example.com",
};

const CATEGORIES_CYCLE = [
  "Groceries",
  "Utilities",
  "Dining",
  "Travel",
] as const;

function makeExpenses(count: number): ExpenseResource[] {
  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const paidByElena = num % 2 === 0;
    const day = String(28 - idx).padStart(2, "0");
    const cat = CATEGORIES_CYCLE[idx % CATEGORIES_CYCLE.length];
    return {
      id: `exp-${num}`,
      groupId: "grp-apt4b",
      createdBy: paidByElena ? "u-elena" : "u-alex",
      paidBy: paidByElena ? "u-elena" : "u-alex",
      payer: paidByElena ? USERS["u-elena"] : USERS["u-alex"],
      description: `${cat} Entry #${num}`,
      category: cat,
      expenseDate: `2026-11-${day}T12:00:00.000Z`,
      amountCents: num * 2000,
      currency: "USD",
      splitMethod: "EQUAL",
      splitBreakdown: [
        { userId: "u-alex", shareCents: num * 1000 },
        { userId: "u-elena", shareCents: num * 1000 },
      ],
      receiptUrl: null,
      isLocked: num >= 7,
      createdAt: `2026-11-${day}T12:00:00.000Z`,
      updatedAt: `2026-11-${day}T12:00:00.000Z`,
    };
  });
}

function filterAndSortResourceExpenses(params: {
  expenses: ExpenseResource[];
  activeGroupId: string;
  currentUserId: string;
  ownership: NonNullable<ListExpensesRequest["ownership"]>;
  status: NonNullable<ListExpensesRequest["status"]>;
  searchQuery: string;
  category: string;
  sortBy: NonNullable<ListExpensesRequest["sortBy"]>;
}): ExpenseResource[] {
  const {
    expenses,
    activeGroupId,
    currentUserId,
    ownership,
    status,
    searchQuery,
    category,
    sortBy,
  } = params;
  const q = searchQuery.trim().toLowerCase();
  const filtered = expenses.filter((e) => {
    if (activeGroupId !== "all" && e.groupId !== activeGroupId) return false;
    if (!matchesExpenseCategory(e.category, category)) return false;
    if (ownership === "paid-by-me" && e.paidBy !== currentUserId) return false;
    if (
      ownership === "split-with-me" &&
      !e.splitBreakdown.some((s) => s.userId === currentUserId)
    )
      return false;
    if (status === "settled" && !e.isLocked) return false;
    if (status === "pending" && e.isLocked) return false;
    if (
      q &&
      !e.description.toLowerCase().includes(q) &&
      !e.category.toLowerCase().includes(q) &&
      !e.payer.fullName.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case "date-asc":
        return a.expenseDate.localeCompare(b.expenseDate);
      case "amount-desc":
        return b.amountCents - a.amountCents;
      case "amount-asc":
        return a.amountCents - b.amountCents;
      case "share-desc": {
        const aShare =
          a.splitBreakdown.find((s) => s.userId === currentUserId)
            ?.shareCents ?? 0;
        const bShare =
          b.splitBreakdown.find((s) => s.userId === currentUserId)
            ?.shareCents ?? 0;
        return bShare - aShare;
      }
      case "date-desc":
      default:
        return b.expenseDate.localeCompare(a.expenseDate);
    }
  });
}

function buildExpensesPagePayload(params: {
  expenses: ExpenseResource[];
  activeGroupId?: string;
  cycleSlug?: string;
  cat?: string;
  ownership?: NonNullable<ListExpensesRequest["ownership"]>;
  status?: NonNullable<ListExpensesRequest["status"]>;
  q?: string;
  sort?: NonNullable<ListExpensesRequest["sortBy"]>;
  page?: number;
  pageSize?: number;
  personalShareCapCents?: number | null;
}) {
  const {
    expenses,
    activeGroupId = "grp-apt4b",
    cycleSlug = "2026-11",
    cat = "all",
    ownership = "all",
    status = "all",
    q = "",
    sort = "date-desc",
    page = 1,
    pageSize = 8,
    personalShareCapCents = 100000,
  } = params;

  const totalAmount = expenses.reduce((s, e) => s + e.amountCents, 0);
  const personalShare = expenses.reduce(
    (s, e) =>
      s +
      (e.splitBreakdown.find((b) => b.userId === "u-alex")?.shareCents ?? 0),
    0,
  );
  const categoryMap = new Map<
    string,
    { amountCents: number; transactionCount: number }
  >();
  for (const e of expenses) {
    const prev = categoryMap.get(e.category) ?? {
      amountCents: 0,
      transactionCount: 0,
    };
    categoryMap.set(e.category, {
      amountCents: prev.amountCents + e.amountCents,
      transactionCount: prev.transactionCount + 1,
    });
  }
  const cycleSummaries: GroupCycleSummaryResource[] = [
    {
      id: "gcs-apt-nov",
      groupId: "grp-apt4b",
      billingCycleId: null,
      cycleSlug,
      currency: "USD",
      totalExpensesCents: totalAmount,
      totalSettledCents: 0,
      transactionCount: expenses.length,
      categoryTotals: Array.from(categoryMap.entries()).map(
        ([category, v]) => ({
          category,
          amountCents: v.amountCents,
          transactionCount: v.transactionCount,
        }),
      ),
      memberTotals: [
        { userId: "u-alex", paidCents: 0, shareCents: personalShare },
      ],
      updatedAt: "2026-11-28T12:00:00.000Z",
    },
  ];
  const pendingCount = expenses.filter((e) => !e.isLocked).length;
  const balances: GroupBalanceResource[] = [
    {
      groupId: "grp-apt4b",
      userId: "u-alex",
      user: USERS["u-alex"],
      currency: "USD",
      balanceCents: -1000,
      unsettledExpenseCount: pendingCount,
      updatedAt: "2026-11-28T12:00:00.000Z",
    },
  ];
  const debts: GroupDebtResource[] = [
    {
      id: "debt-1",
      groupId: "grp-apt4b",
      payerId: "u-alex",
      payer: USERS["u-alex"],
      recipientId: "u-elena",
      recipient: USERS["u-elena"],
      amountCents: 1000,
      currency: "USD",
      updatedAt: "2026-11-28T12:00:00.000Z",
    },
  ];

  const summary: ReturnType<typeof computeExpensesKpiSummary> =
    computeExpensesKpiSummary({
      scopedGroups: EXPENSE_GROUPS,
      balances,
      debts,
      cycleSummaries,
      prevCycleSummaries: [],
      currentUserId: "u-alex",
      activeGroupId,
      cycleSlug,
      effectiveDisplayCurrency: "USD",
      personalShareCapCents,
    });

  const filtered = filterAndSortResourceExpenses({
    expenses,
    activeGroupId,
    currentUserId: "u-alex",
    ownership,
    status,
    searchQuery: q,
    category: cat,
    sortBy: sort,
  });

  const totalCount = filtered.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const paged = filtered.slice(startIdx, startIdx + pageSize);

  const pagination = {
    page: safePage,
    pageSize,
    totalItems: totalCount,
    totalPages,
    hasNextPage: safePage < totalPages,
    hasPreviousPage: safePage > 1,
  };

  return {
    initialExpenses: paged,
    filteredExpenses: filtered,
    initialSummary: summary,
    initialBalances: balances,
    initialDebts: debts,
    initialCycleSummaries: cycleSummaries,
    initialPagination: pagination,
  };
}

function mockExpensesFetch(params: {
  expenses: ExpenseResource[];
  settlements?: SettlementResource[];
  personalShareCapCents?: number | null;
}) {
  const fn = vi.fn<typeof fetch>(async (input) => {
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
            cursor: "2026-11-28T12:00:00.000Z",
            notifications: [],
            unreadCount: 0,
            ledgerUpdatedAt: null,
            hasChanges: false,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path === "/api/expenses/report") {
      const reportRows = params.expenses.map((e) => ({
        expenseId: e.id,
        groupId: e.groupId,
        cycleSlug: "2026-11",
        expenseDate: e.expenseDate,
        description: e.description,
        category: e.category,
        paidBy: e.paidBy,
        payer: e.payer,
        amountCents: e.amountCents,
        currency: e.currency,
        splitMethod: e.splitMethod,
        isLocked: e.isLocked,
        syncedAt: e.updatedAt,
      }));
      return new Response(
        JSON.stringify({
          data: reportRows,
          meta: {
            truncated: false,
            totalCount: reportRows.length,
            limit: 1000,
            cycleSlug: "2026-11",
            lastSyncedAt: null,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path === "/api/expenses") {
      const qs = parsed.searchParams;
      const built = buildExpensesPagePayload({
        expenses: params.expenses,
        activeGroupId: qs.get("groupId") || "grp-apt4b",
        cycleSlug: qs.get("cycleSlug") || "2026-11",
        cat: qs.get("category") || "all",
        ownership:
          (qs.get("ownership") as NonNullable<
            ListExpensesRequest["ownership"]
          >) || "all",
        status:
          (qs.get("status") as NonNullable<ListExpensesRequest["status"]>) ||
          "all",
        q: qs.get("searchQuery") || "",
        sort:
          (qs.get("sortBy") as NonNullable<ListExpensesRequest["sortBy"]>) ||
          "date-desc",
        page: Number.parseInt(qs.get("page") || "1", 10) || 1,
        pageSize: Number.parseInt(qs.get("pageSize") || "8", 10) || 8,
        personalShareCapCents: params.personalShareCapCents ?? 100000,
      });
      return new Response(
        JSON.stringify({
          data: built.initialExpenses,
          meta: {
            pagination: built.initialPagination,
            totalCount: built.filteredExpenses.length,
            groupId: "grp-apt4b",
            cycleSlug: "2026-11",
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (path.endsWith("/cycle-summaries")) {
      const cycleSlug = parsed.searchParams.get("cycleSlug") || "2026-11";
      if (cycleSlug === "2026-11") {
        const built = buildExpensesPagePayload({
          expenses: params.expenses,
          personalShareCapCents: params.personalShareCapCents ?? 100000,
        });
        return new Response(
          JSON.stringify({ data: built.initialCycleSummaries }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path.endsWith("/balances")) {
      const built = buildExpensesPagePayload({ expenses: params.expenses });
      return new Response(JSON.stringify({ data: built.initialBalances }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path.endsWith("/debts")) {
      const built = buildExpensesPagePayload({ expenses: params.expenses });
      return new Response(JSON.stringify({ data: built.initialDebts }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/settlements") {
      return new Response(JSON.stringify({ data: params.settlements ?? [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (path === "/api/billing-cycles") {
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  HTMLAnchorElement.prototype.click = originalAnchorClick;
  vi.restoreAllMocks();
});

beforeEach(() => {
  mockPathname = "/expenses";
  mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
  window.history.replaceState(
    null,
    "",
    "/expenses?group=grp-apt4b&cycle=2026-11",
  );
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

describe("ExpensesClient v2 & Global Cmd+K Search", () => {
  it(
    "renders v2 KPIs with Monthly Cap ProgressBar, Category pills, Ownership/Status/Sort dropdowns, 8-column Table + Pagination, CSV export, and removes Recurring & insight cards",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });
      const expenses = makeExpenses(10);
      const settlements: SettlementResource[] = [
        {
          id: "set-1",
          groupId: "grp-apt4b",
          payerId: "u-alex",
          payer: USERS["u-alex"],
          recipientId: "u-elena",
          recipient: USERS["u-elena"],
          amountCents: 1000,
          currency: "USD",
          paymentRail: "VENMO",
          settlementHandleId: null,
          status: "CONFIRMED",
          confirmedBy: "u-elena",
          confirmedAt: "2026-11-22T18:00:00.000Z",
          settledAt: "2026-11-22T18:00:00.000Z",
        },
      ];

      const clickedLinks: Array<{ href: string; download: string }> = [];
      HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        clickedLinks.push({
          href: this.getAttribute("href") ?? "",
          download: this.getAttribute("download") ?? "",
        });
      };
      if (typeof URL.createObjectURL !== "function") {
        Object.defineProperty(URL, "createObjectURL", {
          configurable: true,
          writable: true,
          value: () => "blob:mock-url",
        });
      }
      if (typeof URL.revokeObjectURL !== "function") {
        Object.defineProperty(URL, "revokeObjectURL", {
          configurable: true,
          writable: true,
          value: () => undefined,
        });
      }

      const fetchMock = mockExpensesFetch({
        expenses,
        settlements,
        personalShareCapCents: 100000,
      });
      const init = buildExpensesPagePayload({
        expenses,
        personalShareCapCents: 100000,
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
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={init.initialExpenses}
            initialBalances={init.initialBalances}
            initialDebts={init.initialDebts}
            initialCycleSummaries={init.initialCycleSummaries}
            initialSettlements={settlements}
            initialBillingCycles={[]}
            initialSummary={init.initialSummary}
            initialPagination={init.initialPagination}
          />
        </AppShell>,
      );

      expect(
        screen.queryByRole("tab", { name: /Recurring/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Household Run-Rate Analysis/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Smart Split Recommendation/i),
      ).not.toBeInTheDocument();

      const totalCard = screen.getByTestId("kpi-total-group-expenses");
      expect(within(totalCard).getByText("$1,100.00")).toBeInTheDocument();
      expect(
        within(totalCard).getByText(/10 filtered expenses/i),
      ).toBeInTheDocument();

      const personalCard = screen.getByTestId("kpi-personal-share");
      expect(within(personalCard).getByText("$550.00")).toBeInTheDocument();
      expect(
        within(personalCard).getByText("50.0% of total"),
      ).toBeInTheDocument();
      expect(
        within(personalCard).getByText("Monthly Cap ($1,000.00)"),
      ).toBeInTheDocument();
      expect(within(personalCard).getByText("55.0%")).toBeInTheDocument();
      const progress = within(personalCard).getByRole("progressbar", {
        name: "Monthly Cap",
      });
      expect(progress).toHaveAttribute("aria-valuenow", "55");

      const unsettledCard = screen.getByTestId("kpi-unsettled-pending");
      expect(
        within(unsettledCard).getByText("Action needed"),
      ).toBeInTheDocument();
      expect(
        within(unsettledCard).getByText(/6 pending items · 1 peer/i),
      ).toBeInTheDocument();

      const table = screen.getByRole("table", { name: "Expenses Ledger" });
      const headers = within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent?.trim());
      expect(headers).toEqual([
        "DATE",
        "MERCHANT & GROUP",
        "CATEGORY",
        "PAID BY",
        "SPLIT",
        "NET IMPACT",
        "STATUS",
        "ACTION",
      ]);

      expect(
        screen.queryByTestId("expenses-mobile-list"),
      ).not.toBeInTheDocument();
      expect(within(table).getByText("Groceries Entry #1")).toBeInTheDocument();
      expect(within(table).getByText("Travel Entry #8")).toBeInTheDocument();
      expect(
        within(table).queryByText("Groceries Entry #9"),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Next" }));
      await waitFor(() =>
        expect(
          within(table).getByText("Groceries Entry #9"),
        ).toBeInTheDocument(),
      );
      expect(
        within(table).queryByText("Groceries Entry #1"),
      ).not.toBeInTheDocument();

      const categoryGroup = screen.getByRole("group", {
        name: "Filter by category",
      });
      expect(
        within(categoryGroup).getByRole("button", { name: "All (10)" }),
      ).toBeInTheDocument();
      await user.click(
        within(categoryGroup).getByRole("button", { name: "Utilities" }),
      );
      await waitFor(() =>
        expect(
          within(table).getByText("Utilities Entry #2"),
        ).toBeInTheDocument(),
      );
      expect(within(table).getByText("Utilities Entry #6")).toBeInTheDocument();
      expect(
        within(table).getByText("Utilities Entry #10"),
      ).toBeInTheDocument();
      expect(
        within(table).queryByText("Groceries Entry #1"),
      ).not.toBeInTheDocument();

      await user.click(
        within(categoryGroup).getByRole("button", { name: "All (10)" }),
      );

      await user.click(screen.getByRole("button", { name: "Ownership" }));
      await user.click(screen.getByRole("option", { name: "Paid by Me" }));
      await waitFor(() =>
        expect(
          within(table).getByText("Groceries Entry #1"),
        ).toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(
          within(table).queryByText("Utilities Entry #2"),
        ).not.toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Ownership" }));
      await user.click(screen.getByRole("option", { name: "All Expenses" }));

      await user.click(screen.getByRole("button", { name: "Status" }));
      await user.click(screen.getByRole("option", { name: "Settled" }));
      await waitFor(() =>
        expect(within(table).getByText("Dining Entry #7")).toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(
          within(table).queryByText("Groceries Entry #1"),
        ).not.toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Status" }));
      await user.click(screen.getByRole("option", { name: "Pending" }));
      await waitFor(() =>
        expect(
          within(table).getByText("Groceries Entry #1"),
        ).toBeInTheDocument(),
      );
      await waitFor(() =>
        expect(
          within(table).queryByText("Dining Entry #7"),
        ).not.toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Sort" }));
      await user.click(
        screen.getByRole("option", { name: "Amount (Highest)" }),
      );
      await waitFor(() => {
        const bodyRows = within(table).getAllByRole("row").slice(1);
        expect(bodyRows[0]).toHaveTextContent("Utilities Entry #6");
      });

      await user.click(screen.getByRole("button", { name: /Export CSV/i }));
      await waitFor(() => {
        expect(
          fetchMock.mock.calls.some(
            ([input]) =>
              String(input) ===
              "/api/expenses/report?cycleSlug=2026-11&groupId=grp-apt4b",
          ),
        ).toBe(true);
      });
      await waitFor(() => {
        expect(clickedLinks).toEqual([
          {
            href: expect.stringMatching(/^blob:/),
            download: "ledgersplit-apt-4b-2026-11.csv",
          },
        ]);
      });
    },
  );

  it(
    "opens Cmd+K Global Search, queries /api/groups and /api/expenses, and navigates to matching expense record",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.startsWith("/api/groups?q=")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  id: "grp-apt4b",
                  name: "Apt 4B Roommates",
                  slug: "apt-4b",
                  baseCurrency: "USD",
                  status: "ACTIVE",
                  billingCycleAnchorDay: 1,
                },
              ],
            }),
          } as Response;
        }
        if (url.startsWith("/api/expenses?searchQuery=")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              data: [
                {
                  id: "exp-1",
                  groupId: "grp-apt4b",
                  description: "Groceries Entry #1",
                  category: "Groceries",
                  amountCents: 2000,
                  currency: "USD",
                  expenseDate: "2026-11-28T12:00:00.000Z",
                },
              ],
            }),
          } as Response;
        }
        return {
          ok: true,
          status: 200,
          json: async () => ({ data: [] }),
        } as Response;
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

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
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={makeExpenses(2)}
            initialSettlements={[]}
            initialBillingCycles={[]}
          />
        </AppShell>,
      );

      fireEvent.keyDown(window, { key: "k", metaKey: true });
      const dialog = screen.getByRole("dialog", { name: "Quick Search" });
      const modalSearch = within(dialog).getByPlaceholderText(
        /Search expenses, merchants, or split groups/i,
      );
      await user.type(modalSearch, "Groceries");

      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/groups?q=Groceries&pageSize=6",
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
        expect(fetchMock).toHaveBeenCalledWith(
          "/api/expenses?searchQuery=Groceries&pageSize=8",
          expect.objectContaining({ signal: expect.any(AbortSignal) }),
        );
      });

      const matchButton = await within(dialog).findByRole("button", {
        name: /Groceries Entry #1/i,
      });
      await user.click(matchButton);

      expect(pushMock).toHaveBeenCalledWith(
        "/expenses?group=grp-apt4b&cycle=2026-11&q=Groceries+Entry+%231",
      );
    },
  );

  it(
    "displays full PAID BY name with max-w-28 truncate tooltip and includes Rent, Supplies & Misc, Entertainment, General filter pills",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });
      const emojiLongPayer = "🔥🚀 Elena Rostova O'Brien";
      const extraExpenses: ExpenseResource[] = [
        {
          ...makeExpenses(1)[0],
          id: "exp-rent",
          description: "Monthly Apartment Rent",
          category: "Rent",
          paidBy: "u-elena",
          payer: { ...USERS["u-elena"], fullName: emojiLongPayer },
        },
        {
          ...makeExpenses(1)[0],
          id: "exp-supplies",
          description: "Paper Towels",
          category: "Supplies & Misc",
        },
        {
          ...makeExpenses(1)[0],
          id: "exp-ent",
          description: "Movie Night",
          category: "Entertainment",
        },
        {
          ...makeExpenses(1)[0],
          id: "exp-gen",
          description: "Misc Fee",
          category: "General",
        },
      ];

      mockExpensesFetch({ expenses: extraExpenses });
      const init = buildExpensesPagePayload({ expenses: extraExpenses });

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
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={init.initialExpenses}
            initialBalances={init.initialBalances}
            initialDebts={init.initialDebts}
            initialCycleSummaries={init.initialCycleSummaries}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={init.initialSummary}
            initialPagination={init.initialPagination}
          />
        </AppShell>,
      );

      const table = screen.getByRole("table", { name: "Expenses Ledger" });
      const payerEl = within(table).getByText(emojiLongPayer);
      expect(payerEl).toHaveAttribute("title", emojiLongPayer);
      expect(payerEl).toHaveClass("max-w-28", "truncate");

      const categoryGroup = screen.getByRole("group", {
        name: "Filter by category",
      });
      const moreBtn = within(categoryGroup).getByRole("button", {
        name: /\+4 more/i,
      });
      await user.click(moreBtn);
      const moreMenu = screen.getByRole("menu", { name: "More categories" });
      const rentBtn = within(moreMenu).getByRole("menuitemradio", {
        name: "Rent",
      });
      expect(rentBtn).toBeInTheDocument();
      expect(
        within(moreMenu).getByRole("menuitemradio", {
          name: "Supplies & Misc",
        }),
      ).toBeInTheDocument();
      expect(
        within(moreMenu).getByRole("menuitemradio", { name: "Entertainment" }),
      ).toBeInTheDocument();
      expect(
        within(moreMenu).getByRole("menuitemradio", { name: "General" }),
      ).toBeInTheDocument();

      await user.click(rentBtn);
      await waitFor(() =>
        expect(
          within(table).queryByText("Paper Towels"),
        ).not.toBeInTheDocument(),
      );
      expect(
        within(table).getByText("Monthly Apartment Rent"),
      ).toBeInTheDocument();
    },
  );

  it(
    "updates URL atomically on category/filter changes, handles rapid filter updates, removes cat on Clear all filters, and syncs on popstate",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });
      const expenses = makeExpenses(8);

      mockExpensesFetch({ expenses });
      const init = buildExpensesPagePayload({ expenses });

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
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={init.initialExpenses}
            initialBalances={init.initialBalances}
            initialDebts={init.initialDebts}
            initialCycleSummaries={init.initialCycleSummaries}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={init.initialSummary}
            initialPagination={init.initialPagination}
          />
        </AppShell>,
      );

      const categoryGroup = screen.getByRole("group", {
        name: "Filter by category",
      });
      await user.click(
        within(categoryGroup).getByRole("button", { name: "Utilities" }),
      );

      expect(new URLSearchParams(window.location.search).get("cat")).toBe(
        "Utilities",
      );
      await waitFor(() => {
        expect(screen.getByTestId("expenses-filtered-count")).toHaveTextContent(
          "Showing 2 of 8 expenses",
        );
      });

      await user.click(screen.getByRole("button", { name: "Ownership" }));
      await user.click(screen.getByRole("option", { name: "Paid by Me" }));

      await user.click(screen.getByRole("button", { name: "Status" }));
      await user.click(screen.getByRole("option", { name: "Pending" }));

      const rapidParams = new URLSearchParams(window.location.search);
      expect(rapidParams.get("cat")).toBe("Utilities");
      expect(rapidParams.get("ownership")).toBe("paid-by-me");
      expect(rapidParams.get("status")).toBe("pending");
      expect(replaceMock).not.toHaveBeenCalled();

      await user.click(
        within(screen.getByTestId("expenses-active-filters")).getByRole(
          "button",
          { name: "Clear all filters" },
        ),
      );
      const clearedParams = new URLSearchParams(window.location.search);
      expect(clearedParams.has("cat")).toBe(false);
      expect(clearedParams.has("ownership")).toBe(false);
      expect(clearedParams.has("status")).toBe(false);
      expect(
        screen.queryByTestId("expenses-active-filters"),
      ).not.toBeInTheDocument();

      window.history.replaceState(
        null,
        "",
        "/expenses?group=grp-apt4b&cycle=2026-11&cat=Utilities",
      );
      fireEvent(window, new PopStateEvent("popstate"));

      await waitFor(() => {
        expect(screen.getByTestId("expenses-filtered-count")).toHaveTextContent(
          "Showing 2 of 8 expenses",
        );
      });
      const table = screen.getByRole("table", { name: "Expenses Ledger" });
      expect(within(table).getByText("Utilities Entry #2")).toBeInTheDocument();
      expect(
        within(table).queryByText("Groceries Entry #1"),
      ).not.toBeInTheDocument();
    },
  );

  it(
    "renders Retry button instead of Add Expense CTA when loadError is present",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });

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
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={[]}
            initialSettlements={[]}
            initialBillingCycles={[]}
            loadError="Failed to fetch expenses from server."
          />
        </AppShell>,
      );

      const retryButtons = screen.getAllByRole("button", { name: "Retry" });
      expect(retryButtons.length).toBeGreaterThanOrEqual(2);
      expect(
        within(screen.getByRole("main")).queryByRole("button", {
          name: "Add Expense",
        }),
      ).not.toBeInTheDocument();

      await user.click(retryButtons[0]);
      expect(refreshMock).toHaveBeenCalledTimes(1);
    },
  );

  it("resolveSplitBreakdown rejects explicit empty splitBreakdown with NO_PARTICIPANTS", () => {
    expect(() =>
      resolveSplitBreakdown({
        amountCents: 2000,
        splitMethod: "EQUAL",
        splitBreakdown: [],
        activeMemberIds: ["u-alex", "u-elena"],
        paidBy: "u-alex",
      }),
    ).toThrow(ValidationDomainError);
  });

  it(
    "handles 404 empty responses on /api/expenses and multi-group metrics without error banners",
    { timeout: 30_000 },
    async () => {
      mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");
      window.history.replaceState(
        null,
        "",
        "/expenses?group=all&cycle=2026-11",
      );

      const multiShellGroups: typeof SHELL_GROUPS = [
        ...SHELL_GROUPS,
        {
          id: "grp-empty",
          name: "New Empty Group",
          slug: "new-empty",
          groupType: "TRIP",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          activeSplitCount: 0,
          members: [
            { id: "u-alex", fullName: "Alex Rivera", sharePercentage: 100 },
          ],
        },
      ];
      const multiInitialGroups: typeof EXPENSE_GROUPS = [
        ...EXPENSE_GROUPS,
        {
          id: "grp-empty",
          name: "New Empty Group",
          slug: "new-empty",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          currentUserRole: "ADMIN",
          currentUserStatus: "ACTIVE",
          members: [
            { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
          ],
        },
      ];

      const fetchMock = vi.fn<typeof fetch>(async (input) => {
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
                cursor: "2026-11-28T12:00:00.000Z",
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
          return new Response(JSON.stringify({ error: "No expenses found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (path === "/api/groups/grp-empty/debts") {
          return new Response(JSON.stringify({ error: "No debts found" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (
          path === "/api/billing-cycles" &&
          parsed.searchParams.get("groupId") === "grp-empty"
        ) {
          return new Response(
            JSON.stringify({ error: "No billing cycles found" }),
            {
              status: 404,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        if (path === "/api/groups/grp-apt4b/balances") {
          return new Response(
            JSON.stringify({
              data: [
                {
                  groupId: "grp-apt4b",
                  userId: "u-alex",
                  user: USERS["u-alex"],
                  currency: "USD",
                  balanceCents: -1000,
                  unsettledExpenseCount: 1,
                  updatedAt: "2026-11-28T12:00:00.000Z",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (path === "/api/groups/grp-apt4b/debts") {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "debt-apt-1",
                  groupId: "grp-apt4b",
                  payerId: "u-alex",
                  payer: USERS["u-alex"],
                  recipientId: "u-elena",
                  recipient: USERS["u-elena"],
                  amountCents: 1000,
                  currency: "USD",
                  updatedAt: "2026-11-28T12:00:00.000Z",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      render(
        <AppShell
          groups={multiShellGroups}
          user={SHELL_USER}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={100000}
            initialGroups={multiInitialGroups}
            initialExpenses={makeExpenses(2)}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialDataUpdatedAt={0}
          />
        </AppShell>,
      );

      await waitFor(() => {
        expect(
          screen.queryByText("Groceries Entry #1"),
        ).not.toBeInTheDocument();
      });
      expect(
        screen.queryByTestId("expenses-load-error-banner"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Unable to load complete ledger/i),
      ).not.toBeInTheDocument();
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes("/api/group-debts"),
        ),
      ).toBe(true);
      expect(
        fetchMock.mock.calls.some(([input]) =>
          String(input).includes("/api/billing-cycles"),
        ),
      ).toBe(true);
    },
  );

  it(
    "renders left-aligned menuitemradio buttons in the +N more category overflow menu",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });
      const overflowExpenses: ExpenseResource[] = [
        {
          ...makeExpenses(1)[0],
          id: "exp-ent",
          description: "Cinema Tickets",
          category: "Entertainment",
        },
        {
          ...makeExpenses(1)[0],
          id: "exp-sup",
          description: "Cleaning Supplies",
          category: "Supplies",
        },
      ];

      mockExpensesFetch({ expenses: overflowExpenses });
      const init = buildExpensesPagePayload({ expenses: overflowExpenses });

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
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={init.initialExpenses}
            initialBalances={init.initialBalances}
            initialDebts={init.initialDebts}
            initialCycleSummaries={init.initialCycleSummaries}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={init.initialSummary}
            initialPagination={init.initialPagination}
          />
        </AppShell>,
      );

      const categoryGroup = screen.getByRole("group", {
        name: "Filter by category",
      });
      await user.click(
        within(categoryGroup).getByRole("button", { name: /\+2 more/i }),
      );

      const moreMenu = screen.getByRole("menu", { name: "More categories" });
      const menuItems = within(moreMenu).getAllByRole("menuitemradio");
      expect(menuItems).toHaveLength(2);
      for (const item of menuItems) {
        expect(item).toHaveClass("justify-between", "text-left", "rounded-sm");
        expect(item).not.toHaveClass("justify-center");
        expect(item).not.toHaveClass("rounded-pill");
      }
    },
  );

  it(
    "shows loading skeleton instead of empty state while switching active group and renders rows once resolved",
    { timeout: 30_000 },
    async () => {
      const user = userEvent.setup({ delay: null });

      const multiShellGroups: typeof SHELL_GROUPS = [
        ...SHELL_GROUPS,
        {
          id: "grp-trip",
          name: "Tahoe Trip",
          slug: "tahoe-trip",
          groupType: "TRIP",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          activeSplitCount: 1,
          members: [
            { id: "u-alex", fullName: "Alex Rivera", sharePercentage: 50 },
            { id: "u-elena", fullName: "Elena Rostova", sharePercentage: 50 },
          ],
        },
      ];
      const multiInitialGroups: typeof EXPENSE_GROUPS = [
        ...EXPENSE_GROUPS,
        {
          id: "grp-trip",
          name: "Tahoe Trip",
          slug: "tahoe-trip",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          currentUserRole: "ADMIN",
          currentUserStatus: "ACTIVE",
          members: [
            { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
            { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
          ],
        },
      ];

      const tripExpense: ExpenseResource = {
        ...makeExpenses(1)[0],
        id: "exp-trip-1",
        groupId: "grp-trip",
        description: "Tahoe Lift Tickets",
        category: "Travel",
        amountCents: 18000,
      };

      const deferredTripExpenses: { resolve?: (value: Response) => void } = {};
      const tripExpensesPending = new Promise<Response>((resolve) => {
        deferredTripExpenses.resolve = resolve;
      });

      const fetchMock = vi.fn<typeof fetch>(async (input) => {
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
                cursor: "2026-11-28T12:00:00.000Z",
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
          path === "/api/expenses" &&
          parsed.searchParams.get("groupId") === "grp-trip"
        ) {
          return tripExpensesPending;
        }
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      });
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      const aptExpenses = makeExpenses(2);
      const init = buildExpensesPagePayload({ expenses: aptExpenses });

      render(
        <AppShell
          groups={multiShellGroups}
          user={SHELL_USER}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={100000}
            initialGroups={multiInitialGroups}
            initialExpenses={init.initialExpenses}
            initialBalances={init.initialBalances}
            initialDebts={init.initialDebts}
            initialCycleSummaries={init.initialCycleSummaries}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={init.initialSummary}
            initialPagination={init.initialPagination}
          />
        </AppShell>,
      );

      await user.click(screen.getByRole("button", { name: /Active Group/i }));
      await user.click(screen.getByRole("option", { name: /Tahoe Trip/i }));

      expect(
        await screen.findByTestId("expenses-table-loading"),
      ).toBeInTheDocument();
      expect(
        screen.queryByText("No expenses in this cycle"),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(/Loading expenses · Tahoe Trip/i),
      ).toBeInTheDocument();

      deferredTripExpenses.resolve?.(
        new Response(
          JSON.stringify({
            data: [tripExpense],
            meta: {
              pagination: {
                page: 1,
                pageSize: 8,
                totalItems: 1,
                totalPages: 1,
                hasNextPage: false,
                hasPreviousPage: false,
              },
              totalCount: 1,
              groupId: "grp-trip",
              cycleSlug: "2026-11",
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      expect(await screen.findByText("Tahoe Lift Tickets")).toBeInTheDocument();
      await waitFor(() => {
        expect(
          screen.queryByTestId("expenses-table-loading"),
        ).not.toBeInTheDocument();
      });
    },
  );
});
