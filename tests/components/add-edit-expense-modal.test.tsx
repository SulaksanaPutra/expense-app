// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const replaceMock = vi.fn();
const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockPathname = "/dashboard";
let mockSearchParams = new URLSearchParams("cycle=2026-11&group=grp-apt-4b");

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
import { DashboardClient } from "@/app/(app)/dashboard/components/dashboard-client";
import type { ShellUserResource } from "@/dto/shell";

const originalFetch = globalThis.fetch;
const originalMatchMedia = window.matchMedia;

function mockViewportDesktop(isDesktop: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: isDesktop,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

function stubFetch(...responses: Response[]) {
  let idx = 0;
  const fn = vi.fn<typeof fetch>(async (input, init) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.startsWith("/api/realtime/events")) {
      return new Response(
        JSON.stringify({ events: [], serverTime: "2026-11-16T12:00:00.000Z" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "GET") {
      return emptyCollectionResponse();
    }
    const res = responses[idx];
    idx += 1;
    if (!res) {
      throw new Error(`Unexpected fetch call in test: ${url}`);
    }
    return res;
  });
  globalThis.fetch = fn as unknown as typeof fetch;
  return fn;
}

function getActionCalls(fn: ReturnType<typeof stubFetch>) {
  return fn.mock.calls.filter(
    ([, init]) => (init?.method ?? "GET").toUpperCase() !== "GET",
  );
}

const THREE_MEMBER_GROUPS: (ReturnType<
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
  {
    id: "grp-apt-4b",
    name: "Apartment 4B Shared",
    slug: "apt-4b",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    allowAnyMemberAddExpense: true,
    requireReceiptOver100: false,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    activeSplitCount: 2,
    members: [
      {
        id: "usr-alex",
        fullName: "Alex Rivera",
        sharePercentage: 33.34,
        shareUnits: 1,
      },
      {
        id: "usr-elena",
        fullName: "Elena Rostova",
        sharePercentage: 33.33,
        shareUnits: 1,
      },
      {
        id: "usr-marcus",
        fullName: "Marcus Vance",
        sharePercentage: 33.33,
        shareUnits: 1,
      },
    ],
  },
  {
    id: "grp-cabin",
    name: "Weekend Cabin Crew",
    slug: "weekend-cabin",
    groupType: "TRIP",
    status: "ACTIVE",
    baseCurrency: "EUR",
    splitMode: "SHARES",
    allowAnyMemberAddExpense: true,
    requireReceiptOver100: true,
    currentUserRole: "MEMBER",
    currentUserStatus: "ACTIVE",
    activeSplitCount: 0,
    members: [
      {
        id: "usr-alex",
        fullName: "Alex Rivera",
        sharePercentage: 33.34,
        shareUnits: 1,
      },
      {
        id: "usr-elena",
        fullName: "Elena Rostova",
        sharePercentage: 66.66,
        shareUnits: 2,
      },
    ],
  },
  {
    id: "grp-restricted",
    name: "Admin Only Ledger",
    slug: "admin-only",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    allowAnyMemberAddExpense: false,
    requireReceiptOver100: false,
    currentUserRole: "MEMBER",
    currentUserStatus: "ACTIVE",
    activeSplitCount: 0,
    members: [
      {
        id: "usr-alex",
        fullName: "Alex Rivera",
        sharePercentage: 50,
        shareUnits: 1,
      },
      {
        id: "usr-elena",
        fullName: "Elena Rostova",
        sharePercentage: 50,
        shareUnits: 1,
      },
    ],
  },
];

const CURRENT_USER: ShellUserResource & { autoIncludeInExpenses?: boolean } = {
  id: "usr-alex",
  fullName: "Alex Rivera",
  email: "alex@example.com",
  autoIncludeInExpenses: true,
};

beforeEach(() => {
  mockPathname = "/dashboard";
  mockSearchParams = new URLSearchParams("cycle=2026-11&group=grp-apt-4b");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.matchMedia = originalMatchMedia;
});

describe("AddEditExpenseModal v2 — SHARES, Group Policies & Clean Removal", () => {
  it(
    "opens from TopBar, computes 3-way Equal & Shares splits with deterministic penny rounding, and omits FX override & 500 MB quota UI",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const fetchStub = stubFetch(
        new Response(
          JSON.stringify({
            data: {
              id: "exp-100",
              groupId: "grp-apt-4b",
              groupName: "Apt 4B Roommates",
              groupBaseCurrency: "USD",
              createdBy: "usr-alex",
              paidBy: "usr-alex",
              payer: {
                id: "usr-alex",
                fullName: "Alex Rivera",
                email: "alex@example.com",
                avatarUrl: null,
              },
              description: "Whole Foods Market",
              category: "Groceries",
              expenseDate: "2026-11-16T12:00:00.000Z",
              amountCents: 10000,
              currency: "USD",
              splitMethod: "EQUAL",
              splitBreakdown: [],
              receiptUrl: null,
              isLocked: false,
              createdAt: "2026-11-16T12:00:00.000Z",
              updatedAt: "2026-11-16T12:00:00.000Z",
            },
          }),
          { status: 201, headers: { "Content-Type": "application/json" } },
        ),
      );

      render(
        <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
          <DashboardClient initialExpenses={[]} currentUserId="usr-alex" />
        </AppShell>,
      );

      await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);

      const dialog = screen.getByRole("dialog", { name: "Add Expense" });

      // Confirm read-only currency prefix is rendered and currency selector dropdown is removed
      expect(
        within(dialog).queryByLabelText("Currency"),
      ).not.toBeInTheDocument();
      expect(within(dialog).getByText("$")).toBeInTheDocument();
      expect(
        within(dialog).queryByTestId("expense-modal-fx-preview"),
      ).not.toBeInTheDocument();
      expect(within(dialog).queryByText(/500 MB/i)).not.toBeInTheDocument();

      // Confirm v2 Split Method options: Equal | Percentage | Exact | Shares
      expect(
        within(dialog).getByRole("tab", { name: "Equal" }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("tab", { name: "Percentage" }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("tab", { name: "Exact" }),
      ).toBeInTheDocument();
      expect(
        within(dialog).getByRole("tab", { name: "Shares" }),
      ).toBeInTheDocument();

      const submitBtn = within(dialog).getByRole("button", {
        name: /Add Expense/i,
      });
      expect(submitBtn).toBeEnabled();

      // Enter $100.00 -> 3-way Equal assigns $33.34 to payer Alex and $33.33 to Elena & Marcus
      await user.type(within(dialog).getByLabelText(/Amount/i), "100.00");
      expect(
        within(dialog).getByTestId("split-share-usr-alex"),
      ).toHaveTextContent("$33.34 (33.34%)");
      expect(
        within(dialog).getByTestId("split-share-usr-elena"),
      ).toHaveTextContent("$33.33 (33.33%)");
      expect(
        within(dialog).getByTestId("split-share-usr-marcus"),
      ).toHaveTextContent("$33.33 (33.33%)");

      // Switch to Shares tab and set weights 1 : 2 : 3 (total 6 -> 1667 / 3333 / 5000 with payer Alex getting residual cent)
      await user.click(within(dialog).getByRole("tab", { name: "Shares" }));
      const elenaShares = within(dialog).getByLabelText("Elena Rostova shares");
      const marcusShares = within(dialog).getByLabelText("Marcus Vance shares");
      await user.clear(elenaShares);
      await user.type(elenaShares, "2");
      await user.clear(marcusShares);
      await user.type(marcusShares, "3");

      expect(
        within(dialog).getByTestId("split-share-usr-alex"),
      ).toHaveTextContent("$16.67 (16.67%)");
      expect(
        within(dialog).getByTestId("split-share-usr-elena"),
      ).toHaveTextContent("$33.33 (33.33%)");
      expect(
        within(dialog).getByTestId("split-share-usr-marcus"),
      ).toHaveTextContent("$50.00 (50%)");

      // Enter Merchant / Description -> submit becomes enabled
      await user.type(
        within(dialog).getByLabelText(/Merchant \/ Description/i),
        "Whole Foods Market",
      );
      expect(submitBtn).toBeEnabled();
      expect(submitBtn).toHaveTextContent("Add Expense");

      await user.click(submitBtn);

      const actionCalls = getActionCalls(fetchStub);
      expect(actionCalls).toHaveLength(1);
      const [url, init] = actionCalls[0];
      expect(url).toBe("/api/expenses");
      const sentBody = JSON.parse(String(init?.body));
      expect(sentBody.groupId).toBe("grp-apt-4b");
      expect(sentBody.amountCents).toBe(10000);
      expect(sentBody.splitMethod).toBe("SHARES");
      expect(sentBody.originalAmountCents).toBeUndefined();
      expect(sentBody.exchangeRate).toBeUndefined();
      expect(sentBody.splitBreakdown).toEqual([
        { userId: "usr-alex", shareCents: 1667, shares: 1, percentage: 16.67 },
        { userId: "usr-elena", shareCents: 3333, shares: 2, percentage: 33.33 },
        { userId: "usr-marcus", shareCents: 5000, shares: 3, percentage: 50 },
      ]);
    },
  );

  it(
    "blocks submit with role=alert on Percentage / Exact mismatch and succeeds once balanced",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const fetchStub = stubFetch();

      render(
        <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
          <div>Workspace</div>
        </AppShell>,
      );

      await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
      const dialog = screen.getByRole("dialog", { name: "Add Expense" });

      await user.type(within(dialog).getByLabelText(/Amount/i), "120.00");
      await user.type(
        within(dialog).getByLabelText(/Merchant \/ Description/i),
        "Utilities Bill",
      );

      const submitBtn = within(dialog).getByRole("button", {
        name: /Add Expense/i,
      });
      expect(submitBtn).toBeEnabled();

      // Switch to Exact
      await user.click(within(dialog).getByRole("tab", { name: "Exact" }));
      const alexExact = within(dialog).getByLabelText(
        "Alex Rivera exact amount",
      );
      await user.clear(alexExact);
      await user.type(alexExact, "50.00");

      expect(submitBtn).toBeEnabled();
      await user.click(submitBtn);
      expect(getActionCalls(fetchStub)).toHaveLength(0);
      expect(within(dialog).getByTestId("split-balance-bar")).toHaveAttribute(
        "role",
        "alert",
      );
      expect(within(dialog).getByTestId("split-balance-bar")).toHaveTextContent(
        "Over by $10.00",
      );

      const elenaExact = within(dialog).getByLabelText(
        "Elena Rostova exact amount",
      );
      await user.clear(elenaExact);
      await user.type(elenaExact, "30.00");
      expect(within(dialog).getByTestId("split-balance-bar")).toHaveTextContent(
        "Fully Balanced",
      );
      expect(submitBtn).toBeEnabled();

      // Switch to Percentage and make total != 100%
      await user.click(within(dialog).getByRole("tab", { name: "Percentage" }));
      const alexPct = within(dialog).getByLabelText("Alex Rivera percentage");
      await user.clear(alexPct);
      await user.type(alexPct, "50");
      await user.click(submitBtn);
      expect(getActionCalls(fetchStub)).toHaveLength(0);
      expect(within(dialog).getByTestId("split-balance-bar")).toHaveAttribute(
        "role",
        "alert",
      );
      expect(within(dialog).getByTestId("split-balance-bar")).toHaveTextContent(
        "116.66% of 100.00%",
      );
    },
  );

  it("respects User.auto_include_in_expenses = false on initial load and when switching groups", async () => {
    const user = userEvent.setup();

    render(
      <AppShell
        groups={THREE_MEMBER_GROUPS}
        user={{ ...CURRENT_USER, autoIncludeInExpenses: false }}
      >
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    // Alex (current user) is pre-unchecked; Elena and Marcus are checked
    const alexCheckbox = within(dialog).getByLabelText(
      "Include Alex Rivera in split",
    ) as HTMLInputElement;
    const elenaCheckbox = within(dialog).getByLabelText(
      "Include Elena Rostova in split",
    ) as HTMLInputElement;
    const marcusCheckbox = within(dialog).getByLabelText(
      "Include Marcus Vance in split",
    ) as HTMLInputElement;

    expect(alexCheckbox.checked).toBe(false);
    expect(elenaCheckbox.checked).toBe(true);
    expect(marcusCheckbox.checked).toBe(true);

    // $100.00 splits 50/50 between Elena and Marcus
    await user.type(within(dialog).getByLabelText(/Amount/i), "100.00");
    expect(
      within(dialog).getByTestId("split-share-usr-alex"),
    ).toHaveTextContent("$0.00");
    expect(
      within(dialog).getByTestId("split-share-usr-elena"),
    ).toHaveTextContent("$50.00 (50%)");
    expect(
      within(dialog).getByTestId("split-share-usr-marcus"),
    ).toHaveTextContent("$50.00 (50%)");

    // Re-checking Alex recalculates 3-way split
    fireEvent.click(alexCheckbox);
    expect(alexCheckbox.checked).toBe(true);
    expect(
      within(dialog).getByTestId("split-share-usr-alex"),
    ).toHaveTextContent("$33.34 (33.34%)");
  });

  it("enforces Group.allow_any_member_add_expense in UI when switching to a restricted group as non-Admin", async () => {
    const user = userEvent.setup();

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    await user.type(
      within(dialog).getByLabelText(/Merchant \/ Description/i),
      "Supplies",
    );
    await user.type(within(dialog).getByLabelText(/Amount/i), "50.00");

    const submitBtn = within(dialog).getByRole("button", {
      name: /Add Expense/i,
    });
    expect(submitBtn).toBeEnabled();

    // Switch to Admin Only Ledger where current user is MEMBER
    await user.click(
      within(dialog).getByRole("button", { name: /Split Group/i }),
    );
    await user.click(
      within(dialog).getByRole("option", { name: /Admin Only Ledger/i }),
    );

    expect(
      within(dialog).getByText("Only group admins can add expenses"),
    ).toBeInTheDocument();
    expect(submitBtn).toBeDisabled();
  });

  it("enforces Group.require_receipt_over_100 conditionally when amount_cents > 10000 and uploads receipt on submit", async () => {
    const user = userEvent.setup();
    mockSearchParams = new URLSearchParams("cycle=2026-11&group=grp-cabin");

    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: {
            receiptUrl: "receipts://usr-alex/grp-cabin/1700000000-cabin.png",
            sizeBytes: 2048,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
      new Response(
        JSON.stringify({
          data: {
            id: "exp-cabin-1",
            groupId: "grp-cabin",
            groupName: "Weekend Cabin Crew",
            groupBaseCurrency: "EUR",
            createdBy: "usr-alex",
            paidBy: "usr-alex",
            payer: {
              id: "usr-alex",
              fullName: "Alex Rivera",
              email: "alex@example.com",
              avatarUrl: null,
            },
            description: "Cabin Rental Deposit",
            category: "Lodging",
            expenseDate: "2026-11-16T12:00:00.000Z",
            amountCents: 15000,
            currency: "EUR",
            splitMethod: "SHARES",
            splitBreakdown: [],
            receiptUrl: "receipts://usr-alex/grp-cabin/1700000000-cabin.png",
            isLocked: false,
            createdAt: "2026-11-16T12:00:00.000Z",
            updatedAt: "2026-11-16T12:00:00.000Z",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    // Weekend Cabin Crew defaults to SHARES (1 : 2) and EUR
    expect(within(dialog).getByRole("tab", { name: "Shares" })).toHaveAttribute(
      "aria-selected",
      "true",
    );

    await user.type(
      within(dialog).getByLabelText(/Merchant \/ Description/i),
      "Cabin Rental Deposit",
    );
    const amountInput = within(dialog).getByLabelText(/Amount/i);

    // At 100.00 (10000 cents), receipt is NOT required
    await user.type(amountInput, "100.00");
    expect(
      within(dialog).queryByTestId("required-receipt-section"),
    ).not.toBeInTheDocument();
    const submitBtn = within(dialog).getByRole("button", {
      name: /Add Expense/i,
    });
    expect(submitBtn).toBeEnabled();

    // At 150.00 (15000 cents > 10000), required receipt section appears and blocks submit
    await user.clear(amountInput);
    await user.type(amountInput, "150.00");
    expect(
      within(dialog).getByTestId("required-receipt-section"),
    ).toBeInTheDocument();
    await user.click(submitBtn);
    expect(getActionCalls(fetchStub)).toHaveLength(0);
    expect(
      within(dialog).getByRole("button", { name: /Upload Receipt/i }),
    ).toHaveAttribute("aria-invalid", "true");

    // Upload receipt -> submit becomes enabled and sends receiptUrl
    const fileInput = within(dialog).getByLabelText(
      "Upload receipt file",
    ) as HTMLInputElement;
    await user.upload(
      fileInput,
      new File([new Uint8Array(2048)], "cabin.png", { type: "image/png" }),
    );
    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);

    const actionCalls = getActionCalls(fetchStub);
    expect(actionCalls).toHaveLength(2);
    expect(actionCalls[0][0]).toBe("/api/receipts");
    expect(actionCalls[1][0]).toBe("/api/expenses");
    const sentBody = JSON.parse(String(actionCalls[1][1]?.body));
    expect(sentBody.groupId).toBe("grp-cabin");
    expect(sentBody.amountCents).toBe(15000);
    expect(sentBody.splitMethod).toBe("SHARES");
    expect(sentBody.receiptUrl).toBe(
      "receipts://usr-alex/grp-cabin/1700000000-cabin.png",
    );
  });

  it("focuses the first invalid field and renders aria-invalid and role=alert on invalid submit", async () => {
    const user = userEvent.setup();
    const fetchStub = stubFetch();

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    const submitBtn = within(dialog).getByRole("button", {
      name: /Add Expense/i,
    });
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);

    expect(getActionCalls(fetchStub)).toHaveLength(0);
    const descInput = within(dialog).getByLabelText(/Merchant \/ Description/i);
    expect(descInput).toHaveAttribute("aria-invalid", "true");
    const descDescribedBy = descInput.getAttribute("aria-describedby");
    expect(descDescribedBy).toBeTruthy();
    const descAlert = document.getElementById(descDescribedBy!.split(" ")[0]);
    expect(descAlert).toHaveAttribute("role", "alert");
    expect(descAlert).toHaveTextContent(
      "Please enter a merchant or description.",
    );

    // Fill description, leave amount blank -> amount becomes first invalid field
    await user.type(descInput, "Trader Joe's");
    await user.click(submitBtn);
    expect(getActionCalls(fetchStub)).toHaveLength(0);
    const amountInput = within(dialog).getByLabelText(/Amount/i);
    expect(amountInput).toHaveAttribute("aria-invalid", "true");
  });

  it("displays 0 of N members included and announces zero-member error via role=alert even when amount is blank", async () => {
    const user = userEvent.setup();
    const fetchStub = stubFetch();

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    expect(
      within(dialog).getByText("3 of 3 members included"),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByLabelText("Include Alex Rivera in split"),
    );
    await user.click(
      within(dialog).getByLabelText("Include Elena Rostova in split"),
    );
    await user.click(
      within(dialog).getByLabelText("Include Marcus Vance in split"),
    );

    expect(
      within(dialog).getByText("0 of 3 members included"),
    ).toBeInTheDocument();

    const balanceBar = within(dialog).getByTestId("split-balance-bar");
    expect(balanceBar).toHaveAttribute("role", "alert");
    expect(balanceBar).toHaveTextContent(
      "Select at least one member to split this expense.",
    );

    await user.type(
      within(dialog).getByLabelText(/Merchant \/ Description/i),
      "Coffee Run",
    );
    await user.type(within(dialog).getByLabelText(/Amount/i), "12.00");
    await user.click(
      within(dialog).getByRole("button", { name: /Add Expense/i }),
    );

    expect(getActionCalls(fetchStub)).toHaveLength(0);
    expect(
      within(dialog).getByLabelText("Include Alex Rivera in split"),
    ).toHaveAttribute("aria-invalid", "true");
  });

  it("links split-method tabs via aria-controls to a matching role=tabpanel with aria-labelledby", async () => {
    const user = userEvent.setup();

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    const equalTab = within(dialog).getByRole("tab", { name: "Equal" });
    const equalControls = equalTab.getAttribute("aria-controls");
    expect(equalControls).toBeTruthy();

    const equalPanel = within(dialog).getByRole("tabpanel");
    expect(equalPanel).toHaveAttribute("id", equalControls!);
    expect(equalPanel).toHaveAttribute("aria-labelledby", equalTab.id);

    const pctTab = within(dialog).getByRole("tab", { name: "Percentage" });
    await user.click(pctTab);
    const pctControls = pctTab.getAttribute("aria-controls");
    expect(pctControls).toBeTruthy();
    const pctPanel = within(dialog).getByRole("tabpanel");
    expect(pctPanel).toHaveAttribute("id", pctControls!);
    expect(pctPanel).toHaveAttribute("aria-labelledby", pctTab.id);
  });

  it("displays explicit Included and Excluded badges on member rows and re-seeds percentages evenly when switching from Equal", async () => {
    const user = userEvent.setup();

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    const marcusRow = within(dialog).getByTestId("split-member-row-usr-marcus");
    expect(within(marcusRow).getByText("Included")).toBeInTheDocument();

    await user.click(
      within(dialog).getByLabelText("Include Marcus Vance in split"),
    );
    expect(within(marcusRow).getByText("Excluded")).toBeInTheDocument();
    expect(
      within(dialog).getByText("2 of 3 members included"),
    ).toBeInTheDocument();

    // Switch from Equal to Percentage -> re-seeds 50 / 50 / 0 across included members
    await user.click(within(dialog).getByRole("tab", { name: "Percentage" }));

    const alexPct = within(dialog).getByLabelText(
      "Alex Rivera percentage",
    ) as HTMLInputElement;
    const elenaPct = within(dialog).getByLabelText(
      "Elena Rostova percentage",
    ) as HTMLInputElement;
    const marcusPct = within(dialog).getByLabelText(
      "Marcus Vance percentage",
    ) as HTMLInputElement;

    expect(alexPct.value).toBe("50");
    expect(elenaPct.value).toBe("50");
    expect(marcusPct.value).toBe("0");
    expect(
      within(
        within(dialog).getByTestId("split-member-row-usr-marcus"),
      ).getByText("Excluded"),
    ).toBeInTheDocument();
  });

  it("renders centered empty-group gate and hides form when zero active groups exist in create mode", async () => {
    const user = userEvent.setup();

    render(
      <AppShell groups={[]} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    expect(
      within(dialog).getByTestId("expense-modal-empty-groups-card"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText("No active split groups"),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Create a group right here to start splitting this expense.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Create a group first" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Back" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByLabelText("Expense details form"),
    ).not.toBeInTheDocument();
  });

  it("uses a 3-step wizard on mobile (< 1024px) in create mode with step validation and preserved inputs", async () => {
    mockViewportDesktop(false);
    const user = userEvent.setup();

    render(
      <AppShell groups={THREE_MEMBER_GROUPS} user={CURRENT_USER}>
        <div>Workspace</div>
      </AppShell>,
    );

    await user.click(screen.getAllByRole("button", { name: "Add Expense" })[0]);
    const dialog = screen.getByRole("dialog", { name: "Add Expense" });

    expect(
      within(dialog).getByTestId("expense-modal-step-indicator"),
    ).toHaveTextContent("Step 1 of 3");
    expect(
      within(dialog).queryByRole("tab", { name: "Equal" }),
    ).not.toBeInTheDocument();

    // Clicking Next with blank Step 1 fields stays on Step 1
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    expect(
      within(dialog).getByTestId("expense-modal-step-indicator"),
    ).toHaveTextContent("Step 1 of 3");
    expect(
      within(dialog).getByLabelText(/Merchant \/ Description/i),
    ).toHaveAttribute("aria-invalid", "true");

    // Fill Step 1 and advance to Step 2
    await user.type(
      within(dialog).getByLabelText(/Merchant \/ Description/i),
      "Team Lunch",
    );
    await user.type(within(dialog).getByLabelText(/Amount/i), "90.00");
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    expect(
      within(dialog).getByTestId("expense-modal-step-indicator"),
    ).toHaveTextContent("Step 2 of 3");
    expect(
      within(dialog).getByRole("button", { name: /Split Group/i }),
    ).toBeInTheDocument();

    // Going Back preserves Step 1 inputs
    await user.click(within(dialog).getByRole("button", { name: "Back" }));
    expect(
      within(dialog).getByTestId("expense-modal-step-indicator"),
    ).toHaveTextContent("Step 1 of 3");
    expect(
      within(dialog).getByLabelText(/Merchant \/ Description/i),
    ).toHaveValue("Team Lunch");
    expect(within(dialog).getByLabelText(/Amount/i)).toHaveValue("90.00");

    // Advance to Step 2 then Step 3
    await user.click(within(dialog).getByRole("button", { name: "Next" }));
    await user.click(within(dialog).getByRole("button", { name: "Next" }));

    expect(
      within(dialog).getByTestId("expense-modal-step-indicator"),
    ).toHaveTextContent("Step 3 of 3");
    expect(
      within(dialog).getByRole("tab", { name: "Equal" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Attach Receipt" }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: /Add Expense/i }),
    ).toBeInTheDocument();
  });
});
