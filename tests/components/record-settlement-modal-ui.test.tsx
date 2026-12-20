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
import { emptyCollectionResponse } from "../helpers/mock-api-response";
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

import { AppShell } from "@/components/shell/app-shell";
import { ExpensesClient } from "@/app/(app)/expenses/components/expenses-client";
import {
  RecordSettlementModal,
  type RecordSettlementModalProps,
} from "@/components/shared/record-settlement-modal";
import type { ExpenseResource } from "@/dto/expenses";
import type { SettlementResource } from "@/dto/settlements";
import type { ShellUserResource } from "@/dto/shell";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";

const TS = "2026-11-27T12:00:00.000Z";

const DEBTS: RecordSettlementModalProps["debts"][number][] = [
  {
    id: "debt-marcus-alex",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    currency: "USD",
    payerId: "u-marcus",
    payer: {
      id: "u-marcus",
      fullName: "Marcus Vance",
      email: "marcus@example.com",
      avatarUrl: null,
    },
    recipientId: "u-alex",
    recipient: {
      id: "u-alex",
      fullName: "Alex Rivera",
      email: "alex@example.com",
      avatarUrl: null,
    },
    recipientSettlementHandles: [
      {
        id: "hdl-alex-venmo",
        userId: "u-alex",
        provider: "VENMO",
        handle: "@alex-rivera-99",
        displayNote: "Primary Venmo",
        isDefault: true,
        createdAt: TS,
        updatedAt: TS,
      },
    ],
    amountCents: 12000,
    updatedAt: TS,
  },
  {
    id: "debt-elena-alex",
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    currency: "USD",
    payerId: "u-elena",
    payer: {
      id: "u-elena",
      fullName: "Elena Rostova",
      email: "elena@example.com",
      avatarUrl: null,
    },
    recipientId: "u-alex",
    recipient: {
      id: "u-alex",
      fullName: "Alex Rivera",
      email: "alex@example.com",
      avatarUrl: null,
    },
    recipientSettlementHandles: [
      {
        id: "hdl-alex-venmo",
        userId: "u-alex",
        provider: "VENMO",
        handle: "@alex-rivera-99",
        displayNote: "Primary Venmo",
        isDefault: true,
        createdAt: TS,
        updatedAt: TS,
      },
    ],
    amountCents: 4500,
    updatedAt: TS,
  },
];

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

beforeEach(() => {
  mockPathname = "/expenses";
  mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

describe("RecordSettlementModal & ExpensesClient FORMER_MEMBER settlement UI", () => {
  it(
    "pre-fills full owed balance, generates Venmo Log & Link deep link with @handle, and submits partial settlement",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const onSettled = vi.fn();
      const onClose = vi.fn();

      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            id: "set-1",
            groupId: "grp-apt4b",
            payerId: "u-marcus",
            payer: {
              id: "u-marcus",
              fullName: "Marcus Vance",
              email: "marcus@example.com",
              avatarUrl: null,
            },
            recipientId: "u-alex",
            recipient: {
              id: "u-alex",
              fullName: "Alex Rivera",
              email: "alex@example.com",
              avatarUrl: null,
            },
            amountCents: 5000,
            currency: "USD",
            paymentRail: "VENMO",
            settlementHandleId: "hdl-alex-venmo",
            status: "CONFIRMED",
            confirmedBy: "u-alex",
            confirmedAt: TS,
            settledAt: TS,
          },
        }),
      } as Response);

      const { rerender } = render(
        <RecordSettlementModal
          open={true}
          onClose={onClose}
          debts={DEBTS}
          currentUserId="u-marcus"
          onSettled={onSettled}
        />,
      );

      const debtorDialog = screen.getByRole("dialog", {
        name: "Record Settlement",
      });
      expect(
        within(debtorDialog).getByText("Recipient confirmation required"),
      ).toBeInTheDocument();
      expect(
        within(debtorDialog).getByRole("button", {
          name: /Mark as Paid \(Pending Confirmation\)/i,
        }),
      ).toBeEnabled();
      expect(
        within(debtorDialog).getByRole("link", { name: /Open Venmo/i }),
      ).toHaveAttribute(
        "href",
        expect.stringContaining(
          "venmo://paycharge?txn=pay&recipients=alex-rivera-99&amount=120.00",
        ),
      );

      // Re-render as creditor (u-alex) who can confirm & record the settlement
      rerender(
        <RecordSettlementModal
          open={true}
          onClose={onClose}
          debts={DEBTS}
          currentUserId="u-alex"
          onSettled={onSettled}
        />,
      );

      const dialog = screen.getByRole("dialog", { name: "Record Settlement" });
      const amountInput = within(dialog).getByLabelText(
        /Settlement Amount \(USD\)/i,
      ) as HTMLInputElement;

      // Full owed balance pre-filled
      expect(amountInput.value).toBe("120.00");
      expect(
        within(dialog).getByTestId("recipient-settlement-tag"),
      ).toHaveTextContent("@alex-rivera-99");
      expect(
        within(dialog).getByTestId("settlement-progress-hint"),
      ).toHaveTextContent(/Full settlement: clears this balance to \$0\.00/i);

      const venmoLink = within(dialog).getByRole("link", {
        name: /Open Venmo/i,
      });
      expect(venmoLink).toHaveAttribute(
        "href",
        expect.stringContaining(
          "venmo://paycharge?txn=pay&recipients=alex-rivera-99&amount=120.00",
        ),
      );

      // Edit to partial amount ($50.00)
      await user.clear(amountInput);
      await user.type(amountInput, "50.00");

      expect(
        within(dialog).getByTestId("settlement-progress-hint"),
      ).toHaveTextContent(/Partial payment: \$70\.00 will remain unsettled/i);
      expect(
        within(dialog).getByRole("link", { name: /Open Venmo/i }),
      ).toHaveAttribute(
        "href",
        expect.stringContaining(
          "venmo://paycharge?txn=pay&recipients=alex-rivera-99&amount=50.00",
        ),
      );

      // Zero amount blocks submission
      await user.clear(amountInput);
      await user.type(amountInput, "0");
      expect(
        within(dialog).getByRole("button", { name: /Mark as Settled/i }),
      ).toBeDisabled();

      // Restore partial amount and submit
      await user.clear(amountInput);
      await user.type(amountInput, "50.00");
      const submitBtn = within(dialog).getByRole("button", {
        name: /Mark as Settled/i,
      });
      expect(submitBtn).toBeEnabled();
      await user.click(submitBtn);

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          "/api/settlements",
          expect.objectContaining({
            method: "POST",
          }),
        );
      });
      const [, postInit] = fetchSpy.mock.calls[0];
      expect(JSON.parse(String(postInit?.body))).toEqual(
        expect.objectContaining({
          groupId: "grp-apt4b",
          payerId: "u-marcus",
          recipientId: "u-alex",
          amountCents: 5000,
          paymentRail: "VENMO",
          settlementHandleId: "hdl-alex-venmo",
        }),
      );

      expect(onSettled).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
  );

  it(
    "allows FORMER_MEMBER on /expenses to record partial settlement, updates KPI & watermark-locks expense, while blocking AddEditExpenseModal",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();

      const shellGroups: (ReturnType<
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
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          groupType: "RESIDENTIAL",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          currentUserStatus: "FORMER_MEMBER",
          activeSplitCount: 1,
          members: [
            { id: "u-alex", fullName: "Alex Rivera", sharePercentage: 50 },
            { id: "u-elena", fullName: "Elena Rostova", sharePercentage: 50 },
          ],
        },
      ];

      const expenseGroups: ExpensesClientProps["initialGroups"][number][] = [
        {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: 200000,
          billingCycleAnchorDay: 1,
          currentUserRole: "MEMBER",
          currentUserStatus: "FORMER_MEMBER",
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
            {
              userId: "u-marcus",
              fullName: "Marcus Vance",
              status: "FORMER_MEMBER",
            },
          ],
        },
      ];

      const expenses: ExpenseResource[] = [
        {
          id: "exp-1",
          groupId: "grp-apt4b",
          createdBy: "u-alex",
          paidBy: "u-alex",
          payer: {
            id: "u-alex",
            fullName: "Alex Rivera",
            email: "alex@example.com",
            avatarUrl: null,
          },
          description: "November Rent & Internet",
          category: "Rent & Housing",
          expenseDate: "2026-11-05T12:00:00.000Z",
          amountCents: 30000,
          currency: "USD",
          splitMethod: "EQUAL",
          splitBreakdown: [
            { userId: "u-alex", shareCents: 10000 },
            { userId: "u-elena", shareCents: 10000 },
            { userId: "u-marcus", shareCents: 10000 },
          ],
          receiptUrl: null,
          isLocked: false,
          createdAt: "2026-11-05T12:00:00.000Z",
          updatedAt: "2026-11-05T12:00:00.000Z",
        },
      ];

      const initialSummary: ReturnType<typeof computeExpensesKpiSummary> = {
        totalGroupExpensesCents: 30000,
        previousCycleExpensesCents: 0,
        momDeltaPercent: null,
        transactionCount: 1,
        activeMemberCount: 2,
        personalShareCents: 10000,
        personalShareOfTotalPercent: 33.3,
        personalShareCapCents: null,
        personalCapPercent: null,
        unsettledTotalCents: 10000,
        pendingItemsCount: 1,
        pendingPeerCount: 1,
        youOweCount: 1,
        youOwePeerCount: 1,
        youOweCents: 10000,
        owedToYouCount: 0,
        owedToYouCents: 0,
        netSettlementCents: -10000,
        operationalBudgetCents: 200000,
        budgetUtilizationPercent: 15,
        displayCurrency: "USD",
        hasMixedCurrencies: false,
        isFxRolledUp: false,
        nextSettlementDateIso: "2026-12-01T00:00:00.000Z",
        nextSettlementDateLabel: "Dec 1, 2026",
        categoryTotals: [
          {
            category: "Rent & Housing",
            amountCents: 30000,
            transactionCount: 1,
          },
        ],
      };

      const initialDebts: RecordSettlementModalProps["debts"][number][] = [
        {
          id: "debt-marcus-alex",
          groupId: "grp-apt4b",
          groupName: "Apt 4B Roommates",
          currency: "USD",
          payerId: "u-marcus",
          payer: {
            id: "u-marcus",
            fullName: "Marcus Vance",
            email: "marcus@example.com",
            avatarUrl: null,
          },
          recipientId: "u-alex",
          recipient: {
            id: "u-alex",
            fullName: "Alex Rivera",
            email: "alex@example.com",
            avatarUrl: null,
          },
          recipientSettlementHandles: [
            {
              id: "hdl-alex-venmo",
              userId: "u-alex",
              provider: "VENMO",
              handle: "@alex-rivera-99",
              displayNote: null,
              isDefault: true,
              createdAt: TS,
              updatedAt: TS,
            },
          ],
          amountCents: 10000,
          updatedAt: TS,
        },
      ];

      const shellUser: ShellUserResource = {
        id: "u-marcus",
        fullName: "Marcus Vance",
        email: "marcus@example.com",
      };

      const recordedSettlements: SettlementResource[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.startsWith("/api/realtime/events")) {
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
        if (url === "/api/settlements" && init?.method === "POST") {
          const newSettlement: SettlementResource = {
            id: "set-former-1",
            groupId: "grp-apt4b",
            payerId: "u-marcus",
            payer: {
              id: "u-marcus",
              fullName: "Marcus Vance",
              email: "marcus@example.com",
              avatarUrl: null,
            },
            recipientId: "u-alex",
            recipient: {
              id: "u-alex",
              fullName: "Alex Rivera",
              email: "alex@example.com",
              avatarUrl: null,
            },
            amountCents: 4000,
            currency: "USD",
            paymentRail: "VENMO",
            settlementHandleId: null,
            status: "CONFIRMED",
            confirmedBy: "u-alex",
            confirmedAt: TS,
            settledAt: TS,
          };
          recordedSettlements.push(newSettlement);
          return new Response(JSON.stringify({ data: newSettlement }), {
            status: 201,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (url.startsWith("/api/expenses")) {
          const isSettled = recordedSettlements.length > 0;
          const hydrated: ExpenseResource[] = expenses.map((e) => ({
            ...e,
            isLocked: isSettled,
          }));
          return new Response(
            JSON.stringify({
              data: hydrated,
              meta: {
                pagination: {
                  page: 1,
                  pageSize: 8,
                  totalItems: hydrated.length,
                  totalPages: 1,
                  hasNextPage: false,
                  hasPreviousPage: false,
                },
                totalCount: hydrated.length,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/debts")) {
          const isSettled = recordedSettlements.length > 0;
          return new Response(
            JSON.stringify({
              data: [
                {
                  ...initialDebts[0],
                  amountCents: isSettled ? 6000 : 10000,
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return emptyCollectionResponse();
      });

      render(
        <AppShell groups={shellGroups} user={shellUser} initialCycle="2026-11">
          <ExpensesClient
            currentUserId="u-marcus"
            userBaseCurrency="USD"
            personalShareCapCents={null}
            initialGroups={expenseGroups}
            initialExpenses={expenses}
            initialDebts={initialDebts}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={initialSummary}
          />
        </AppShell>,
      );

      // Former member banner is visible
      expect(screen.getByText("Former Member Access")).toBeInTheDocument();

      // Add Expense modal blocks FORMER_MEMBER from logging expenses
      await user.click(screen.getByRole("button", { name: "Add Expense" }));
      const addDialog = screen.getByRole("dialog", { name: /Add Expense/i });
      expect(
        within(addDialog).getByText("Former members cannot log expenses"),
      ).toBeInTheDocument();
      expect(
        within(addDialog).getByRole("button", { name: /Add Expense/i }),
      ).toBeDisabled();
      await user.click(
        within(addDialog).getByRole("button", { name: "Cancel" }),
      );

      // Open RecordSettlementModal via Settle now
      const unsettledCard = screen.getByTestId("kpi-unsettled-pending");
      await waitFor(() => {
        expect(within(unsettledCard).getByText("$100.00")).toBeInTheDocument();
      });
      await user.click(
        within(unsettledCard).getByRole("button", { name: /Settle now/i }),
      );

      const settleDialog = screen.getByRole("dialog", {
        name: "Record Settlement",
      });

      // Only Marcus's self-involved pair is listed
      await user.click(
        within(settleDialog).getByRole("button", { name: /Settlement Pair/i }),
      );
      const pairOptions = within(settleDialog).getAllByRole("option");
      expect(pairOptions).toHaveLength(1);
      expect(pairOptions[0]).toHaveTextContent(
        /You → Alex Rivera \(\$100\.00\)/i,
      );
      await user.click(pairOptions[0]);

      // Non-admin FORMER_MEMBER debtor sees payout link and InfoNote, but cannot unilaterally submit
      expect(
        within(settleDialog).getByRole("link", { name: /Open Venmo/i }),
      ).toBeInTheDocument();
      expect(
        within(settleDialog).getByText("Recipient confirmation required"),
      ).toBeInTheDocument();
      expect(
        within(settleDialog).getByRole("button", {
          name: /Mark as Paid \(Pending Confirmation\)/i,
        }),
      ).toBeEnabled();
      await user.click(
        within(settleDialog).getByRole("button", { name: "Cancel" }),
      );

      // Creditor / ADMIN Alex records the $40.00 partial settlement on /expenses
      cleanup();
      const adminGroups: ExpensesClientProps["initialGroups"][number][] = [
        {
          ...expenseGroups[0],
          currentUserRole: "ADMIN",
          currentUserStatus: "ACTIVE",
        },
      ];
      render(
        <AppShell
          groups={shellGroups}
          user={{
            id: "u-alex",
            fullName: "Alex Rivera",
            email: "alex@example.com",
          }}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={null}
            initialGroups={adminGroups}
            initialExpenses={expenses}
            initialDebts={initialDebts}
            initialSettlements={[]}
            initialBillingCycles={[]}
            initialSummary={{
              ...initialSummary,
              unsettledTotalCents: 10000,
              youOweCents: 0,
              owedToYouCents: 10000,
              netSettlementCents: 10000,
            }}
          />
        </AppShell>,
      );

      const adminUnsettledCard = screen.getByTestId("kpi-unsettled-pending");
      await waitFor(() => {
        expect(
          within(adminUnsettledCard).getByRole("button", {
            name: /Settle now/i,
          }),
        ).toBeEnabled();
      });
      await user.click(
        within(adminUnsettledCard).getByRole("button", { name: /Settle now/i }),
      );
      const adminDialog = screen.getByRole("dialog", {
        name: "Record Settlement",
      });
      await user.click(
        within(adminDialog).getByRole("button", { name: /Settlement Pair/i }),
      );
      await user.click(
        within(adminDialog).getByRole("option", {
          name: /Marcus Vance → You/i,
        }),
      );
      const amountInput = within(adminDialog).getByLabelText(
        /Settlement Amount \(USD\)/i,
      ) as HTMLInputElement;
      await user.clear(amountInput);
      await user.type(amountInput, "40.00");

      await user.click(
        within(adminDialog).getByRole("button", { name: /Mark as Settled/i }),
      );

      // Expense becomes Locked by watermark after creditor/admin records settlement
      await waitFor(() => {
        expect(
          within(
            screen.getByRole("table", { name: "Expenses Ledger" }),
          ).getByText("Locked"),
        ).toBeInTheDocument();
      });
    },
  );

  it(
    "pre-selects the creditor default SettlementHandle, supports switching handles (Venmo/Zelle/Cash App), and records settlementHandleId on partial payment",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const onSettled = vi.fn();
      const onClose = vi.fn();

      const multiHandleDebts: RecordSettlementModalProps["debts"][number][] = [
        {
          id: "debt-jordan-sarah",
          groupId: "grp-cabin",
          groupName: "Weekend Cabin Crew",
          currency: "USD",
          payerId: "u-jordan",
          payer: {
            id: "u-jordan",
            fullName: "Jordan Doe",
            email: "jordan@example.com",
            avatarUrl: null,
          },
          recipientId: "u-sarah",
          recipient: {
            id: "u-sarah",
            fullName: "Sarah Chen",
            email: "sarah@example.com",
            avatarUrl: null,
          },
          recipientSettlementHandles: [
            {
              id: "hdl-cashapp",
              userId: "u-sarah",
              provider: "CASH_APP",
              handle: "$sarahchen",
              displayNote: "Backup Cash App",
              isDefault: false,
              createdAt: TS,
              updatedAt: TS,
            },
            {
              id: "hdl-venmo-default",
              userId: "u-sarah",
              provider: "VENMO",
              handle: "@sarah-chen",
              displayNote: "Primary Venmo",
              isDefault: true,
              createdAt: TS,
              updatedAt: TS,
            },
            {
              id: "hdl-zelle",
              userId: "u-sarah",
              provider: "ZELLE",
              handle: "sarah@example.com",
              displayNote: "Chase Zelle",
              isDefault: false,
              createdAt: TS,
              updatedAt: TS,
            },
          ],
          amountCents: 21540,
          updatedAt: TS,
        },
      ];

      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            id: "set-mh-1",
            groupId: "grp-cabin",
            payerId: "u-jordan",
            payer: {
              id: "u-jordan",
              fullName: "Jordan Doe",
              email: "jordan@example.com",
              avatarUrl: null,
            },
            recipientId: "u-sarah",
            recipient: {
              id: "u-sarah",
              fullName: "Sarah Chen",
              email: "sarah@example.com",
              avatarUrl: null,
            },
            amountCents: 10000,
            currency: "USD",
            paymentRail: "CASH_APP",
            settlementHandleId: "hdl-cashapp",
            status: "CONFIRMED",
            confirmedBy: "u-sarah",
            confirmedAt: "2026-11-28T12:00:00.000Z",
            settledAt: "2026-11-28T12:00:00.000Z",
          },
        }),
      } as Response);

      render(
        <RecordSettlementModal
          open={true}
          onClose={onClose}
          debts={multiHandleDebts}
          currentUserId="u-jordan"
          isGroupAdmin={true}
          onSettled={onSettled}
        />,
      );

      const dialog = screen.getByRole("dialog", { name: "Record Settlement" });

      // Default handle (Venmo @sarah-chen) is pre-selected even though Cash App was first in array
      expect(
        within(dialog).getByTestId("recipient-settlement-tag"),
      ).toHaveTextContent("@sarah-chen");
      expect(within(dialog).getByText("Primary Venmo")).toBeInTheDocument();
      expect(
        within(dialog).getByRole("link", { name: /Open Venmo/i }),
      ).toHaveAttribute(
        "href",
        expect.stringContaining("recipients=sarah-chen&amount=215.40"),
      );

      // Switch to Cash App handle via Settlement Handle switcher
      await user.click(
        within(dialog).getByRole("button", { name: /Settlement Handle/i }),
      );
      await user.click(
        within(dialog).getByRole("option", { name: /Cash App · \$sarahchen/i }),
      );
      expect(
        within(dialog).getByTestId("recipient-settlement-tag"),
      ).toHaveTextContent("$sarahchen");
      expect(
        within(dialog).getByRole("link", { name: /Open Cash App/i }),
      ).toHaveAttribute("href", "https://cash.app/$sarahchen/215.40");

      // Partial payment validation: 0 disables submit, $100.00 shows remaining $115.40
      const amountInput = within(dialog).getByLabelText(
        /Settlement Amount \(USD\)/i,
      ) as HTMLInputElement;
      await user.clear(amountInput);
      await user.type(amountInput, "0.00");
      expect(
        within(dialog).getByRole("button", { name: /Mark as Settled/i }),
      ).toBeDisabled();

      await user.clear(amountInput);
      await user.type(amountInput, "100.00");
      expect(
        within(dialog).getByTestId("settlement-progress-hint"),
      ).toHaveTextContent(/Partial payment: \$115\.40 will remain unsettled/i);

      await user.click(
        within(dialog).getByRole("button", { name: /Mark as Settled/i }),
      );

      await waitFor(() => {
        expect(fetchSpy).toHaveBeenCalledWith(
          "/api/settlements",
          expect.objectContaining({
            method: "POST",
          }),
        );
      });
      const [, postInit] = fetchSpy.mock.calls[0];
      expect(JSON.parse(String(postInit?.body))).toEqual(
        expect.objectContaining({
          groupId: "grp-cabin",
          payerId: "u-jordan",
          recipientId: "u-sarah",
          amountCents: 10000,
          paymentRail: "CASH_APP",
          settlementHandleId: "hdl-cashapp",
        }),
      );
      expect(onSettled).toHaveBeenCalledTimes(1);
    },
  );

  it("truncates long group name badge with max-w-50 so payer and recipient names do not collapse", () => {
    const longGroupDebt: RecordSettlementModalProps["debts"][number][] = [
      {
        id: "debt-sarah-max",
        groupId: "grp-long",
        groupName: "Summer Mediterranean Villa & Yacht Charter 2026 Extended",
        currency: "USD",
        payerId: "u-sarah",
        payer: {
          id: "u-sarah",
          fullName: "Sarah Johnson",
          email: "sarah@example.com",
          avatarUrl: null,
        },
        recipientId: "u-max",
        recipient: {
          id: "u-max",
          fullName: "Maximilian Vance",
          email: "max@example.com",
          avatarUrl: null,
        },
        amountCents: 25000,
        updatedAt: TS,
      },
    ];

    render(
      <RecordSettlementModal
        open={true}
        onClose={vi.fn()}
        debts={longGroupDebt}
        currentUserId="u-alex"
      />,
    );

    const dialog = screen.getByRole("dialog", { name: "Record Settlement" });
    const badge = within(dialog).getByTitle(
      "Summer Mediterranean Villa & Yacht Charter 2026 Extended",
    );
    expect(badge).toHaveClass("max-w-50", "truncate", "shrink-0");
    expect(within(dialog).getByTitle("Sarah Johnson")).toHaveClass(
      "min-w-0",
      "truncate",
    );
    expect(within(dialog).getByTitle("Maximilian Vance")).toHaveClass(
      "min-w-0",
      "truncate",
    );
  });
});
