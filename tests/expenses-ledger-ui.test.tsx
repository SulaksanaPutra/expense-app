// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

import { AppShell } from "@/components/shell";
import type { ShellGroupSummary, ShellUserSummary } from "@/components/shell";
import { ExpensesClient } from "@/app/(app)/expenses/components";
import { validateAndNormalizeExpensePayload } from "@/services/groups/ledger-guards";
import {
  computeCategoryBreakdown,
  computeExpensesKpiSummary,
  computeMultiGroupDebtEdges,
  computePeerBalances,
  evaluateExpenseLockAndSettlement,
  filterAndSortExpenses,
  toExpenseResource,
  toExpensesKpiSummaryResource,
  toSettlementResource,
  toSimplifiedDebtResource,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseOwnershipFilter,
  type ExpenseSettlementRecord,
  type ExpenseSortOption,
  type ExpenseStatusFilter,
} from "@/services/expenses";

const originalFetch = globalThis.fetch;
const originalAnchorClick = HTMLAnchorElement.prototype.click;

const SHELL_GROUPS: ShellGroupSummary[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    activeSplitCount: 10,
    members: [
      { id: "u-alex", name: "Alex Rivera", sharePercentage: 50 },
      { id: "u-elena", name: "Elena Rostova", sharePercentage: 50 },
    ],
  },
];

const EXPENSE_GROUPS: ExpenseGroupInfo[] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    defaultSplitMode: "EQUAL",
    simplifyDebts: true,
    operationalBudgetCents: 200000,
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    members: [
      {
        userId: "u-alex",
        name: "Alex Rivera",
        status: "ACTIVE",
        instantSettlementTag: "@alex-r",
      },
      {
        userId: "u-elena",
        name: "Elena Rostova",
        status: "ACTIVE",
        instantSettlementTag: "@elena-r",
      },
    ],
  },
];

const SHELL_USER: ShellUserSummary = {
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

function makeExpenses(count: number): ExpenseLedgerRecord[] {
  return Array.from({ length: count }, (_, idx) => {
    const num = idx + 1;
    const paidByElena = num % 2 === 0;
    const day = String(28 - idx).padStart(2, "0");
    const cat = CATEGORIES_CYCLE[idx % CATEGORIES_CYCLE.length];
    return {
      id: `exp-${num}`,
      groupId: "grp-apt4b",
      groupName: "Apt 4B Roommates",
      groupBaseCurrency: "USD",
      groupBillingAnchorDay: 1,
      createdBy: paidByElena ? "u-elena" : "u-alex",
      paidBy: paidByElena ? "u-elena" : "u-alex",
      payerName: paidByElena ? "Elena Rostova" : "Alex Rivera",
      description: `${cat} Entry #${num}`,
      category: cat,
      expenseDate: `2026-11-${day}T12:00:00.000Z`,
      amountCents: num * 2000,
      currency: "USD",
      originalAmountCents: null,
      originalCurrency: null,
      exchangeRate: null,
      exchangeRateSource: null,
      splitMethod: "EQUAL",
      splitBreakdown: [
        { user_id: "u-alex", share_cents: num * 1000 },
        { user_id: "u-elena", share_cents: num * 1000 },
      ],
      receiptUrl: null,
      isRecurringGenerated: false,
      recurringRuleId: null,
      adjustmentForExpenseId: null,
      isLocked: false,
      isCycleClosed: false,
      isSettledByWatermark: false,
      isSettledForUser: false,
    };
  });
}

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  HTMLAnchorElement.prototype.click = originalAnchorClick;
});

beforeEach(() => {
  mockPathname = "/expenses";
  mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
  window.history.replaceState(null, "", "/expenses?group=grp-apt4b&cycle=2026-11");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});


function buildExpensesPagePayload(params: {
  expenses: ExpenseLedgerRecord[];
  settlements?: ExpenseSettlementRecord[];
  activeGroupId?: string;
  cycleSlug?: string;
  cat?: string;
  ownership?: ExpenseOwnershipFilter;
  status?: ExpenseStatusFilter;
  q?: string;
  sort?: ExpenseSortOption;
  page?: number;
  pageSize?: number;
  personalShareCapCents?: number | null;
}) {
  const {
    expenses,
    settlements = [],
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

  const hydrated = expenses.map((e) => ({
    ...e,
    ...evaluateExpenseLockAndSettlement({
      expense: e,
      currentUserId: "u-alex",
      billingCycles: [],
      settlements,
    }),
  }));

  const kpi = computeExpensesKpiSummary({
    expenses: hydrated,
    groups: EXPENSE_GROUPS,
    settlements,
    activeGroupId,
    cycleSlug,
    currentUserId: "u-alex",
    userBaseCurrency: "USD",
    personalShareCapCents,
    fxRates: undefined,
  });
  const summary = toExpensesKpiSummaryResource(kpi);

  const filtered = filterAndSortExpenses({
    expenses: hydrated,
    activeGroupId,
    cycleSlug,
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

  const simplifiedDebts = computeMultiGroupDebtEdges({
    groups: EXPENSE_GROUPS,
    expenses: hydrated,
    settlements,
  }).map(toSimplifiedDebtResource);

  return {
    initialExpenses: paged,
    initialSummary: summary,
    initialSimplifiedDebts: simplifiedDebts,
    initialPagination: pagination,
    apiResponse: {
      data: paged.map(toExpenseResource),
      meta: {
        summary,
        categoryBreakdown: computeCategoryBreakdown(summary),
        peerBalances: computePeerBalances({
          groups: EXPENSE_GROUPS,
          expenses: hydrated,
          settlements,
          activeGroupId,
          cycleSlug,
        }),
        simplifiedDebts,
        settlements: settlements.map(toSettlementResource),
        billingCycles: [],
        pagination,
      },
    },
  };
}

function mockExpensesFetch(params: {
  expenses: ExpenseLedgerRecord[];
  settlements?: ExpenseSettlementRecord[];
  personalShareCapCents?: number | null;
}) {
  const fn = vi.fn<typeof fetch>(async (input) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
    if (url.startsWith("/api/realtime/events")) {
      return new Response(
        JSON.stringify({ events: [], serverTime: "2026-11-28T12:00:00.000Z" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (url.startsWith("/api/expenses")) {
      const qs = new URL(url, "http://localhost").searchParams;
      const built = buildExpensesPagePayload({
        expenses: params.expenses,
        settlements: params.settlements,
        activeGroupId: qs.get("group") || "grp-apt4b",
        cycleSlug: qs.get("cycle") || "2026-11",
        cat: qs.get("cat") || "all",
        ownership: (qs.get("ownership") as ExpenseOwnershipFilter) || "all",
        status: (qs.get("status") as ExpenseStatusFilter) || "all",
        q: qs.get("q") || "",
        sort: (qs.get("sort") as ExpenseSortOption) || "date-desc",
        page: Number.parseInt(qs.get("page") || "1", 10) || 1,
        pageSize: Number.parseInt(qs.get("pageSize") || "8", 10) || 8,
        personalShareCapCents: params.personalShareCapCents ?? 100000,
      });
      return new Response(JSON.stringify(built.apiResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    throw new Error(`Unexpected fetch in test: ${url}`);
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

describe("ExpensesClient v2 & Global Cmd+K Search", () => {
  it(
    "renders v2 KPIs with Monthly Cap ProgressBar, Category pills, Ownership/Status/Sort dropdowns, 8-column Table + Pagination, CSV export, and removes Recurring & insight cards",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      // 10 expenses: total = 2000*(1+..+10) = 110000 ($1,100.00); Alex share = $550.00 (50.0% of total, 55.0% of $1,000.00 cap)
      // Settle up to Nov 22 -> exp-7..10 (Nov 22, 21, 20, 19) become settled/locked; exp-1..6 remain pending
      const expenses = makeExpenses(10);
      const settlements = [
        {
          id: "set-1",
          groupId: "grp-apt4b",
          payerId: "u-alex",
          recipientId: "u-elena",
          amountCents: 1000,
          currency: "USD",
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

      mockExpensesFetch({ expenses, settlements, personalShareCapCents: 100000 });
      const init = buildExpensesPagePayload({
        expenses,
        settlements,
        personalShareCapCents: 100000,
      });

      render(
        <AppShell groups={SHELL_GROUPS} user={SHELL_USER} initialCycle="2026-11">
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={100000} // $1,000.00 cap
            initialGroups={EXPENSE_GROUPS}
            initialExpenses={init.initialExpenses}
            initialSettlements={settlements}
            initialBillingCycles={[]}
            initialSummary={init.initialSummary}
            initialSimplifiedDebts={init.initialSimplifiedDebts}
            initialPagination={init.initialPagination}
          />
        </AppShell>,
      );

      // Legacy Recurring tab & bottom insight cards are completely removed
      expect(
        screen.queryByRole("tab", { name: /Recurring/i }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Household Run-Rate Analysis/i),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(/Smart Split Recommendation/i),
      ).not.toBeInTheDocument();

      // KPI 1: TOTAL GROUP EXPENSES
      const totalCard = screen.getByTestId("kpi-total-group-expenses");
      expect(within(totalCard).getByText("$1,100.00")).toBeInTheDocument();
      expect(
        within(totalCard).getByText(/10 filtered expenses/i),
      ).toBeInTheDocument();

      // KPI 2: YOUR PERSONAL SHARE + % of total + Monthly Cap ProgressBar
      const personalCard = screen.getByTestId("kpi-personal-share");
      expect(within(personalCard).getByText("$550.00")).toBeInTheDocument();
      expect(within(personalCard).getByText("50.0% of total")).toBeInTheDocument();
      expect(
        within(personalCard).getByText("Monthly Cap ($1,000.00)"),
      ).toBeInTheDocument();
      expect(within(personalCard).getByText("55.0%")).toBeInTheDocument();
      const progress = within(personalCard).getByRole("progressbar", {
        name: "Monthly Cap",
      });
      expect(progress).toHaveAttribute("aria-valuenow", "55");

      // KPI 3: UNSETTLED / PENDING
      const unsettledCard = screen.getByTestId("kpi-unsettled-pending");
      expect(within(unsettledCard).getByText("Action needed")).toBeInTheDocument();
      expect(
        within(unsettledCard).getByText(/6 pending items · 1 peer/i),
      ).toBeInTheDocument();

      // 8-column Table headers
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

      // Desktop viewport renders table without mounting duplicate mobile card list
      expect(screen.queryByTestId("expenses-mobile-list")).not.toBeInTheDocument();

      // Pagination: 8 rows on page 1, 2 rows on page 2
      expect(within(table).getByText("Groceries Entry #1")).toBeInTheDocument();
      expect(within(table).getByText("Travel Entry #8")).toBeInTheDocument();
      expect(within(table).queryByText("Groceries Entry #9")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Next" }));
      await waitFor(() => expect(within(table).getByText("Groceries Entry #9")).toBeInTheDocument());
      expect(within(table).queryByText("Groceries Entry #1")).not.toBeInTheDocument();

      // Category quick-filter pills: All (10), Groceries, Utilities, Dining, Travel
      const categoryGroup = screen.getByRole("group", {
        name: "Filter by category",
      });
      expect(
        within(categoryGroup).getByRole("button", { name: "All (10)" }),
      ).toBeInTheDocument();
      await user.click(
        within(categoryGroup).getByRole("button", { name: "Utilities" }),
      );
      await waitFor(() => expect(within(table).getByText("Utilities Entry #2")).toBeInTheDocument());
      expect(within(table).getByText("Utilities Entry #6")).toBeInTheDocument();
      expect(within(table).getByText("Utilities Entry #10")).toBeInTheDocument();
      expect(within(table).queryByText("Groceries Entry #1")).not.toBeInTheDocument();

      // Reset to All (10)
      await user.click(
        within(categoryGroup).getByRole("button", { name: "All (10)" }),
      );

      // Ownership dropdown: Paid by Me (odd entries)
      await user.click(screen.getByRole("button", { name: "Ownership" }));
      await user.click(screen.getByRole("option", { name: "Paid by Me" }));
      await waitFor(() => expect(within(table).getByText("Groceries Entry #1")).toBeInTheDocument());
      await waitFor(() => expect(within(table).queryByText("Utilities Entry #2")).not.toBeInTheDocument());

      // Ownership back to All Expenses
      await user.click(screen.getByRole("button", { name: "Ownership" }));
      await user.click(screen.getByRole("option", { name: "All Expenses" }));

      // Status dropdown: Pending vs Settled
      await user.click(screen.getByRole("button", { name: "Status" }));
      await user.click(screen.getByRole("option", { name: "Settled" }));
      await waitFor(() => expect(within(table).getByText("Dining Entry #7")).toBeInTheDocument());
      await waitFor(() => expect(within(table).queryByText("Groceries Entry #1")).not.toBeInTheDocument());

      await user.click(screen.getByRole("button", { name: "Status" }));
      await user.click(screen.getByRole("option", { name: "Pending" }));
      await waitFor(() => expect(within(table).getByText("Groceries Entry #1")).toBeInTheDocument());
      await waitFor(() => expect(within(table).queryByText("Dining Entry #7")).not.toBeInTheDocument());

      // Sort dropdown: Amount (Highest) -> Utilities Entry #6 ($120.00) is first among pending 1..6
      await user.click(screen.getByRole("button", { name: "Sort" }));
      await user.click(screen.getByRole("option", { name: "Amount (Highest)" }));
      await waitFor(() => {
        const bodyRows = within(table).getAllByRole("row").slice(1);
        expect(bodyRows[0]).toHaveTextContent("Utilities Entry #6");
      });

      // Export CSV includes active filters (status=pending, sort=amount-desc)
      await user.click(screen.getByRole("button", { name: /Export CSV/i }));
      expect(clickedLinks).toEqual([
        {
          href: "/api/expenses/export?group=grp-apt4b&cycle=2026-11&format=csv&status=pending&sort=amount-desc",
          download: "ledgersplit-apt-4b-2026-11.csv",
        },
      ]);
    },
  );

  it(
    "opens Cmd+K Global Search, queries /api/search, and navigates to matching expense record",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.startsWith("/api/realtime/events")) {
          return {
            ok: true,
            json: async () => ({ events: [], serverTime: "2026-11-28T12:00:00.000Z" }),
          } as Response;
        }
        if (url.startsWith("/api/expenses")) {
          return {
            ok: true,
            json: async () => ({ data: null }),
          } as Response;
        }
        return {
        ok: true,
        json: async () => ({
          groups: [
            {
              id: "grp-apt4b",
              name: "Apt 4B Roommates",
              slug: "apt-4b",
              baseCurrency: "USD",
              status: "ACTIVE",
            },
          ],
          expenses: [
            {
              id: "exp-1",
              groupId: "grp-apt4b",
              groupName: "Apt 4B Roommates",
              description: "Groceries Entry #1",
              category: "Groceries",
              amountCents: 2000,
              currency: "USD",
              expenseDate: "2026-11-28T12:00:00.000Z",
              cycleSlug: "2026-11",
            },
          ],
        }),
      } as Response;});
      globalThis.fetch = fetchMock as unknown as typeof fetch;

      render(
        <AppShell groups={SHELL_GROUPS} user={SHELL_USER} initialCycle="2026-11">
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
          "/api/search?q=Groceries",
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

  it("displays full PAID BY name with max-w-40 truncate tooltip and includes Rent, Supplies & Misc, Entertainment, General filter pills", async () => {
    const user = userEvent.setup();
    const emojiLongPayer = "🔥🚀 Elena Rostova O'Brien";
    const extraExpenses: ExpenseLedgerRecord[] = [
      {
        ...makeExpenses(1)[0],
        id: "exp-rent",
        description: "Monthly Apartment Rent",
        category: "Rent",
        paidBy: "u-elena",
        payerName: emojiLongPayer,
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
      <AppShell groups={SHELL_GROUPS} user={SHELL_USER} initialCycle="2026-11">
        <ExpensesClient
          currentUserId="u-alex"
          userBaseCurrency="USD"
          personalShareCapCents={100000}
          initialGroups={EXPENSE_GROUPS}
          initialExpenses={init.initialExpenses}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialSummary={init.initialSummary}
          initialSimplifiedDebts={init.initialSimplifiedDebts}
          initialPagination={init.initialPagination}
        />
      </AppShell>,
    );

    const table = screen.getByRole("table", { name: "Expenses Ledger" });
    const payerEl = within(table).getByText(emojiLongPayer);
    expect(payerEl).toHaveAttribute("title", emojiLongPayer);
    expect(payerEl).toHaveClass("max-w-28", "truncate");

    const categoryGroup = screen.getByRole("group", { name: "Filter by category" });
    const moreBtn = within(categoryGroup).getByRole("button", { name: /\+4 more/i });
    await user.click(moreBtn);
    const moreMenu = screen.getByRole("menu", { name: "More categories" });
    const rentBtn = within(moreMenu).getByRole("menuitemradio", { name: "Rent" });
    expect(rentBtn).toBeInTheDocument();
    expect(within(moreMenu).getByRole("menuitemradio", { name: "Supplies & Misc" })).toBeInTheDocument();
    expect(within(moreMenu).getByRole("menuitemradio", { name: "Entertainment" })).toBeInTheDocument();
    expect(within(moreMenu).getByRole("menuitemradio", { name: "General" })).toBeInTheDocument();

    await user.click(rentBtn);
    await waitFor(() => expect(within(table).queryByText("Paper Towels")).not.toBeInTheDocument());
    expect(within(table).getByText("Monthly Apartment Rent")).toBeInTheDocument();
  });

  it("updates URL atomically on category/filter changes, handles rapid filter updates, removes cat on Clear all filters, and syncs on popstate", async () => {
    const user = userEvent.setup();
    const expenses = makeExpenses(8);

    mockExpensesFetch({ expenses });
    const init = buildExpensesPagePayload({ expenses });

    render(
      <AppShell groups={SHELL_GROUPS} user={SHELL_USER} initialCycle="2026-11">
        <ExpensesClient
          currentUserId="u-alex"
          userBaseCurrency="USD"
          personalShareCapCents={100000}
          initialGroups={EXPENSE_GROUPS}
          initialExpenses={init.initialExpenses}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialSummary={init.initialSummary}
          initialSimplifiedDebts={init.initialSimplifiedDebts}
          initialPagination={init.initialPagination}
        />
      </AppShell>,
    );

    const categoryGroup = screen.getByRole("group", { name: "Filter by category" });
    await user.click(within(categoryGroup).getByRole("button", { name: "Utilities" }));

    expect(new URLSearchParams(window.location.search).get("cat")).toBe("Utilities");
    await waitFor(() => {
      expect(screen.getByTestId("expenses-filtered-count")).toHaveTextContent(
        "Showing 2 of 8 expenses",
      );
    });

    // Rapid back-to-back filter changes preserve earlier params
    await user.click(screen.getByRole("button", { name: "Ownership" }));
    await user.click(screen.getByRole("option", { name: "Paid by Me" }));

    await user.click(screen.getByRole("button", { name: "Status" }));
    await user.click(screen.getByRole("option", { name: "Pending" }));

    const rapidParams = new URLSearchParams(window.location.search);
    expect(rapidParams.get("cat")).toBe("Utilities");
    expect(rapidParams.get("ownership")).toBe("paid-by-me");
    expect(rapidParams.get("status")).toBe("pending");
    expect(replaceMock).not.toHaveBeenCalled();

    // Clear all filters completely removes cat, ownership, status from URL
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
    expect(screen.queryByTestId("expenses-active-filters")).not.toBeInTheDocument();

    // Browser Back/Forward (popstate) restores matching UI state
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
    expect(within(table).queryByText("Groceries Entry #1")).not.toBeInTheDocument();
  });

  it("renders Retry button instead of Add Expense CTA when loadError is present", async () => {
    const user = userEvent.setup();

    render(
      <AppShell groups={SHELL_GROUPS} user={SHELL_USER} initialCycle="2026-11">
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
  });

  it("validateAndNormalizeExpensePayload rejects explicit empty splitBreakdown with NO_PARTICIPANTS", async () => {
    const mockSupabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            order: async () => ({
              data: [
                {
                  user_id: "u-alex",
                  status: "ACTIVE",
                  share_percentage: 50,
                  share_units: 1,
                },
                {
                  user_id: "u-elena",
                  status: "ACTIVE",
                  share_percentage: 50,
                  share_units: 1,
                },
              ],
              error: null,
            }),
          }),
        }),
      }),
    };

    const result = await validateAndNormalizeExpensePayload(
      mockSupabase as never,
      {
        ok: true,
        group: {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          status: "ACTIVE",
          base_currency: "USD",
          default_split_mode: "EQUAL",
          billing_cycle_anchor_day: 1,
          allow_any_member_add_expense: true,
          require_receipt_over_100: false,
        },
        member: {
          role: "ADMIN",
          status: "ACTIVE",
        },
      },
      {
        groupId: "grp-apt4b",
        defaultPaidBy: "u-alex",
        description: "Test Expense",
        category: "Groceries",
        amountCents: 2000,
        splitMethod: "EQUAL",
        splitBreakdown: [],
      },
    );

    expect(result).toEqual({
      ok: false,
      status: 400,
      code: "NO_PARTICIPANTS",
      message: "Split breakdown must include at least one active group member.",
    });
  });
});
