// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import "@testing-library/jest-dom/vitest";
import * as React from "react";
import {
  cleanup,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import { AddEditExpenseModal } from "@/components/shared/add-edit-expense-modal";
import { ExpensesClient } from "@/app/(app)/expenses/components/expenses-client";
import type { ExpenseResource } from "@/dto/expenses";
import type { UserResource } from "@/dto/users";
import type { ShellUserResource } from "@/dto/shell";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";

const pushMock = vi.fn();
const replaceMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    refresh: refreshMock,
  }),
  usePathname: () => "/expenses",
  useSearchParams: () => new URLSearchParams("group=grp-1&cycle=2026-11"),
}));

const aliceId = "user-alice";
const bobId = "user-bob";
const charlieId = "user-charlie";

const USERS: Record<string, UserResource> = {
  [aliceId]: {
    id: aliceId,
    fullName: "Alice Admin",
    email: "alice@test.local",
    avatarUrl: null,
  },
  [bobId]: {
    id: bobId,
    fullName: "Bob Member",
    email: "bob@test.local",
    avatarUrl: null,
  },
  [charlieId]: {
    id: charlieId,
    fullName: "Charlie Member",
    email: "charlie@test.local",
    avatarUrl: null,
  },
};

const currentUser: ShellUserResource = {
  id: aliceId,
  fullName: "Alice Admin",
  email: "alice@test.local",
};

const shellGroups: (ReturnType<typeof composeShellState>["groups"][number] & {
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
    id: "grp-1",
    name: "Apt 4B",
    slug: "apt-4b",
    status: "ACTIVE",
    groupType: "RESIDENTIAL",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    activeSplitCount: 3,
    currentUserStatus: "ACTIVE",
    members: [
      { id: aliceId, fullName: "Alice Admin" },
      { id: bobId, fullName: "Bob Member" },
      { id: charlieId, fullName: "Charlie Member" },
    ],
  },
];

vi.mock("@/components/shell/active-group-context", () => ({
  useActiveGroup: () => ({
    groups: shellGroups,
    activeGroupId: "grp-1",
    activeGroup: shellGroups[0],
    cycle: "2026-11",
    user: currentUser,
    updateReceiptStorageUsedBytes: vi.fn(),
    openAddExpense: vi.fn(),
  }),
}));

const lockedExpense: ExpenseResource = {
  id: "exp-locked-1",
  groupId: "grp-1",
  createdBy: aliceId,
  paidBy: aliceId,
  payer: USERS[aliceId],
  description: "Locked 3-Way Electric",
  category: "Utilities",
  expenseDate: "2026-11-10T12:00:00.000Z",
  amountCents: 9000,
  currency: "USD",
  splitMethod: "EQUAL",
  splitBreakdown: [
    { userId: aliceId, shareCents: 3000, percentage: 33.34 },
    { userId: bobId, shareCents: 3000, percentage: 33.33 },
    { userId: charlieId, shareCents: 3000, percentage: 33.33 },
  ],
  receiptUrl: null,
  isLocked: true,
  createdAt: "2026-11-10T12:00:00.000Z",
  updatedAt: "2026-11-10T12:00:00.000Z",
};

const ledgerGroups: ExpensesClientProps["initialGroups"][number][] = [
  {
    id: "grp-1",
    name: "Apt 4B",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 300000,
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: aliceId, fullName: "Alice Admin", status: "ACTIVE" },
      { userId: bobId, fullName: "Bob Member", status: "ACTIVE" },
      { userId: charlieId, fullName: "Charlie Member", status: "ACTIVE" },
    ],
  },
];

describe("Issue #85 — Hybrid Locking & Offsetting Adjustment UI", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders AddEditExpenseModal in adjustment mode and submits to /api/expenses/:id/adjustments", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (_input, init) => {
        const method = (init?.method ?? "GET").toUpperCase();
        if (method === "POST") {
          return new Response(
            JSON.stringify({
              data: {
                id: "adj-1",
                groupId: "grp-1",
                expenseId: "exp-locked-1",
                createdBy: aliceId,
                paidBy: aliceId,
                payer: USERS[aliceId],
                reason: "Adjustment: Locked 3-Way Electric",
                deltaCents: -3000,
                currency: "USD",
                splitMethod: "EQUAL",
                splitBreakdown: [
                  { userId: aliceId, shareCents: -1000 },
                  { userId: bobId, shareCents: -1000 },
                  { userId: charlieId, shareCents: -1000 },
                ],
                adjustedAt: "2026-11-27T12:00:00.000Z",
              },
            }),
            { status: 201, headers: { "Content-Type": "application/json" } },
          );
        }
        return emptyCollectionResponse();
      });

    const onAdjustmentCreated = vi.fn();
    render(
      <AddEditExpenseModal
        open={true}
        onClose={vi.fn()}
        mode="adjustment"
        expense={lockedExpense}
        groups={shellGroups}
        activeGroupId="grp-1"
        currentUser={currentUser}
        cycle="2026-11"
        onAdjustmentCreated={onAdjustmentCreated}
      />,
    );

    expect(
      screen.getByRole("heading", { name: /Log Offsetting Adjustment/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Offsetting Adjustment Mode/i)).toBeInTheDocument();

    const amountInput = screen.getByLabelText(/Amount/i);
    await user.clear(amountInput);
    await user.type(amountInput, "-30.00");

    const saveBtn = screen.getByRole("button", { name: /Save Adjustment/i });
    expect(saveBtn).toBeEnabled();
    await user.click(saveBtn);

    const getPostCalls = () =>
      fetchSpy.mock.calls.filter(
        ([, init]) => (init?.method ?? "GET").toUpperCase() === "POST",
      );
    await waitFor(() => expect(getPostCalls()).toHaveLength(1));
    const [url, init] = getPostCalls()[0];
    expect(url).toBe("/api/expenses/exp-locked-1/adjustments");
    const parsedBody = JSON.parse(String(init?.body)) as Record<
      string,
      unknown
    >;
    expect(parsedBody.groupId).toBe("grp-1");
    await waitFor(() => expect(onAdjustmentCreated).toHaveBeenCalledTimes(1));
  });

  it("shows Log Adjustment for locked expenses and Close & Lock Cycle for ADMIN on ExpensesClient", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.startsWith("/api/expenses")) {
          return new Response(
            JSON.stringify({ data: [lockedExpense], meta: { totalCount: 1 } }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        if (url.startsWith("/api/realtime/events")) {
          return new Response(
            JSON.stringify({
              data: {
                cursor: "2026-11-27T12:00:00.000Z",
                notifications: [],
                unreadCount: 0,
                ledgerUpdatedAt: null,
                hasChanges: false,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/billing-cycles/close") {
          return new Response(
            JSON.stringify({
              data: {
                lockedExpenseCount: 1,
                billingCycle: {
                  id: "bc-1",
                  groupId: "grp-1",
                  periodStart: "2026-11-01",
                  periodEnd: "2026-11-30",
                  status: "CLOSED",
                  closedBy: aliceId,
                  closedAt: "2026-11-27T12:00:00.000Z",
                  createdAt: "2026-11-01T00:00:00.000Z",
                },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return emptyCollectionResponse();
      });

    render(
      <ExpensesClient
        currentUserId={aliceId}
        userBaseCurrency="USD"
        personalShareCapCents={null}
        initialGroups={ledgerGroups}
        initialExpenses={[lockedExpense]}
        initialSettlements={[]}
        initialBillingCycles={[]}
      />,
    );

    const rowMenuTrigger = screen.getByRole("button", {
      name: /Actions for Locked 3-Way Electric/i,
    });
    await user.click(rowMenuTrigger);
    expect(
      screen.getByRole("menuitem", { name: /Log Adjustment/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: /Edit Expense/i }),
    ).not.toBeInTheDocument();

    const closeCycleBtn = screen.getByRole("button", {
      name: /Close & Lock Cycle/i,
    });
    await user.click(closeCycleBtn);

    const dialog = screen.getByRole("dialog");
    const confirmBtn = within(dialog).getByRole("button", {
      name: /Close & Lock Cycle/i,
    });
    await user.click(confirmBtn);

    const getCloseCalls = () =>
      fetchSpy.mock.calls.filter(([input]) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        return url === "/api/billing-cycles/close";
      });
    await waitFor(() => expect(getCloseCalls()).toHaveLength(1));
  });
});
