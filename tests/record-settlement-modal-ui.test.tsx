// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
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

import { AppShell } from "@/components/shell";
import type { ShellGroupSummary, ShellUserSummary } from "@/components/shell";
import { ExpensesClient } from "@/app/(app)/expenses/components";
import { RecordSettlementModal } from "@/components/shared";
import {
  computeCategoryBreakdown,
  computeExpensesKpiSummary,
  computeMultiGroupDebtEdges,
  computePeerBalances,
  evaluateExpenseLockAndSettlement,
  toExpenseResource,
  toExpensesKpiSummaryResource,
  toSettlementResource,
  toSimplifiedDebtResource,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
  type SimplifiedDebtEdge,
} from "@/services/expenses";

const DEBTS: SimplifiedDebtEdge[] = [
  {
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    currency: "USD",
    payerId: "u-marcus",
    payerName: "Marcus Vance",
    recipientId: "u-alex",
    recipientName: "Alex Rivera",
    recipientInstantTag: "alex-rivera-99",
    amountCents: 12000,
  },
  {
    groupId: "grp-apt4b",
    groupName: "Apt 4B Roommates",
    currency: "USD",
    payerId: "u-elena",
    payerName: "Elena Rostova",
    recipientId: "u-alex",
    recipientName: "Alex Rivera",
    recipientInstantTag: "@alex-rivera-99",
    amountCents: 4500,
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
    "pre-fills full owed balance, generates Venmo Log & Link deep link with @instant_settlement_tag, and submits partial settlement",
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
            recipientId: "u-alex",
            amountCents: 5000,
            currency: "USD",
            status: "CONFIRMED",
            settledAt: "2026-11-27T12:00:00.000Z",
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

      const debtorDialog = screen.getByRole("dialog", { name: "Record Settlement" });
      expect(
        within(debtorDialog).getByText(
          "Recipient confirmation required",
        ),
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
          "/api/groups/grp-apt4b/settlements",
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify({
              payer_id: "u-marcus",
              recipient_id: "u-alex",
              amount_cents: 5000,
              payment_rail: "VENMO",
            }),
          }),
        );
      });

      expect(onSettled).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
    },
  );

  it(
    "allows FORMER_MEMBER on /expenses to record partial settlement, updates KPI & watermark-locks expense, while blocking AddEditExpenseModal",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();

      const shellGroups: ShellGroupSummary[] = [
        {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          groupType: "RESIDENTIAL",
          status: "ACTIVE",
          baseCurrency: "USD",
          defaultSplitMode: "EQUAL",
          currentUserStatus: "FORMER_MEMBER",
          activeSplitCount: 1,
          members: [
            { id: "u-alex", name: "Alex Rivera", sharePercentage: 50 },
            { id: "u-elena", name: "Elena Rostova", sharePercentage: 50 },
          ],
        },
      ];

      const expenseGroups: ExpenseGroupInfo[] = [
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
          currentUserRole: "MEMBER",
          currentUserStatus: "FORMER_MEMBER",
          members: [
            {
              userId: "u-alex",
              name: "Alex Rivera",
              status: "ACTIVE",
              instantSettlementTag: "@alex-rivera-99",
            },
            {
              userId: "u-elena",
              name: "Elena Rostova",
              status: "ACTIVE",
              instantSettlementTag: "@elena-r",
            },
            {
              userId: "u-marcus",
              name: "Marcus Vance",
              status: "FORMER_MEMBER",
              instantSettlementTag: null,
            },
          ],
        },
      ];

      const expenses: ExpenseLedgerRecord[] = [
        {
          id: "exp-1",
          groupId: "grp-apt4b",
          groupName: "Apt 4B Roommates",
          groupBaseCurrency: "USD",
          groupBillingAnchorDay: 1,
          createdBy: "u-alex",
          paidBy: "u-alex",
          payerName: "Alex Rivera",
          description: "November Rent & Internet",
          category: "Rent & Housing",
          expenseDate: "2026-11-05T12:00:00.000Z",
          amountCents: 30000,
          currency: "USD",
          originalAmountCents: null,
          originalCurrency: null,
          exchangeRate: null,
          exchangeRateSource: null,
          splitMethod: "EQUAL",
          splitBreakdown: [
            { user_id: "u-alex", share_cents: 10000 },
            { user_id: "u-elena", share_cents: 10000 },
            { user_id: "u-marcus", share_cents: 10000 },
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

      const shellUser: ShellUserSummary = {
        id: "u-marcus",
        fullName: "Marcus Vance",
        email: "marcus@example.com",
      };

      let activeActorId = "u-marcus";
      const recordedSettlements: ExpenseSettlementRecord[] = [];
      vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        if (url.startsWith("/api/realtime/events")) {
          return {
            ok: true,
            json: async () => ({
              data: {
                cursor: "2026-11-28T12:00:00.000Z",
                notifications: [],
                hasChanges: false,
              },
            }),
          } as Response;
        }
        if (
          url.startsWith("/api/groups/grp-apt4b/settlements") &&
          init?.method === "POST"
        ) {
          const newSettlement: ExpenseSettlementRecord = {
            id: "set-former-1",
            groupId: "grp-apt4b",
            payerId: "u-marcus",
            recipientId: "u-alex",
            amountCents: 4000,
            currency: "USD",
            status: "CONFIRMED",
            settledAt: "2026-11-27T12:00:00.000Z",
          };
          recordedSettlements.push(newSettlement);
          return {
            ok: true,
            json: async () => ({
              data: toSettlementResource(newSettlement),
            }),
          } as Response;
        }
        if (url.startsWith("/api/expenses")) {
          const activeGroups =
            activeActorId === "u-alex"
              ? [
                  {
                    ...expenseGroups[0],
                    currentUserRole: "ADMIN" as const,
                    currentUserStatus: "ACTIVE" as const,
                  },
                ]
              : expenseGroups;
          const hydrated = expenses.map((e) => ({
            ...e,
            ...evaluateExpenseLockAndSettlement({
              expense: e,
              currentUserId: activeActorId,
              billingCycles: [],
              settlements: recordedSettlements,
            }),
          }));
          const kpi = computeExpensesKpiSummary({
            expenses: hydrated,
            groups: activeGroups,
            settlements: recordedSettlements,
            activeGroupId: "grp-apt4b",
            cycleSlug: "2026-11",
            currentUserId: activeActorId,
            userBaseCurrency: "USD",
            personalShareCapCents: null,
          });
          const summary = toExpensesKpiSummaryResource(kpi);
          const simplifiedDebts = computeMultiGroupDebtEdges({
            groups: activeGroups,
            expenses: hydrated,
            settlements: recordedSettlements,
          }).map(toSimplifiedDebtResource);
          return {
            ok: true,
            json: async () => ({
              data: hydrated.map(toExpenseResource),
              meta: {
                summary,
                categoryBreakdown: computeCategoryBreakdown(summary),
                peerBalances: computePeerBalances({
                  groups: activeGroups,
                  expenses: hydrated,
                  settlements: recordedSettlements,
                  activeGroupId: "grp-apt4b",
                  cycleSlug: "2026-11",
                }),
                simplifiedDebts,
                settlements: recordedSettlements.map(toSettlementResource),
                billingCycles: [],
              },
            }),
          } as Response;
        }
        throw new Error(`Unexpected fetch in test: ${url}`);
      });

      render(
        <AppShell groups={shellGroups} user={shellUser} initialCycle="2026-11">
          <ExpensesClient
            currentUserId="u-marcus"
            userBaseCurrency="USD"
            personalShareCapCents={null}
            initialGroups={expenseGroups}
            initialExpenses={expenses}
            initialSettlements={[]}
            initialBillingCycles={[]}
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
      await user.click(within(addDialog).getByRole("button", { name: "Cancel" }));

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

      // Only Marcus's self-involved pair is listed (Elena -> Alex is excluded for FORMER_MEMBER)
      await user.click(
        within(settleDialog).getByRole("button", { name: /Settlement Pair/i }),
      );
      const pairOptions = within(settleDialog).getAllByRole("option");
      expect(pairOptions).toHaveLength(1);
      expect(pairOptions[0]).toHaveTextContent(/You → Alex Rivera \(\$100\.00\)/i);
      await user.click(pairOptions[0]);

      // Non-admin FORMER_MEMBER debtor sees payout link and InfoNote, but cannot unilaterally submit
      expect(
        within(settleDialog).getByRole("link", { name: /Open Venmo/i }),
      ).toBeInTheDocument();
      expect(
        within(settleDialog).getByText(
          "Recipient confirmation required",
        ),
      ).toBeInTheDocument();
      expect(
        within(settleDialog).getByRole("button", {
          name: /Mark as Paid \(Pending Confirmation\)/i,
        }),
      ).toBeEnabled();
      await user.click(within(settleDialog).getByRole("button", { name: "Cancel" }));

      // Creditor / ADMIN Alex records the $40.00 partial settlement on /expenses
      cleanup();
      activeActorId = "u-alex";
      const adminGroups: ExpenseGroupInfo[] = [
        {
          ...expenseGroups[0],
          currentUserRole: "ADMIN",
          currentUserStatus: "ACTIVE",
        },
      ];
      render(
        <AppShell
          groups={shellGroups}
          user={{ id: "u-alex", fullName: "Alex Rivera", email: "alex@example.com" }}
          initialCycle="2026-11"
        >
          <ExpensesClient
            currentUserId="u-alex"
            userBaseCurrency="USD"
            personalShareCapCents={null}
            initialGroups={adminGroups}
            initialExpenses={expenses}
            initialSettlements={[]}
            initialBillingCycles={[]}
          />
        </AppShell>,
      );

      const adminUnsettledCard = screen.getByTestId("kpi-unsettled-pending");
      await waitFor(() => {
        expect(
          within(adminUnsettledCard).getByRole("button", { name: /Settle now/i }),
        ).toBeEnabled();
      });
      await user.click(
        within(adminUnsettledCard).getByRole("button", { name: /Settle now/i }),
      );
      const adminDialog = screen.getByRole("dialog", { name: "Record Settlement" });
      await user.click(
        within(adminDialog).getByRole("button", { name: /Settlement Pair/i }),
      );
      await user.click(
        within(adminDialog).getByRole("option", { name: /Marcus Vance → You/i }),
      );
      const amountInput = within(adminDialog).getByLabelText(
        /Settlement Amount \(USD\)/i,
      ) as HTMLInputElement;
      await user.clear(amountInput);
      await user.type(amountInput, "40.00");

      await user.click(
        within(adminDialog).getByRole("button", { name: /Mark as Settled/i }),
      );

      // Expense becomes LOCKED by watermark after creditor/admin records settlement
      await waitFor(() => {
        expect(
          within(screen.getByRole("table", { name: "Expenses Ledger" })).getByText("LOCKED"),
        ).toBeInTheDocument();
      });
    },
  );

  it(
    "pre-selects the creditor default SettlementHandle, supports switching handles (Venmo/Zelle/Cash App), and records settlement_handle_id on partial payment",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const onSettled = vi.fn();
      const onClose = vi.fn();

      const multiHandleDebts: SimplifiedDebtEdge[] = [
        {
          groupId: "grp-cabin",
          groupName: "Weekend Cabin Crew",
          currency: "USD",
          payerId: "u-jordan",
          payerName: "Jordan Doe",
          recipientId: "u-sarah",
          recipientName: "Sarah Chen",
          recipientInstantTag: "@sarah-chen",
          recipientSettlementHandles: [
            {
              id: "hdl-cashapp",
              provider: "CASH_APP",
              handle: "$sarahchen",
              displayNote: "Backup Cash App",
              isDefault: false,
            },
            {
              id: "hdl-venmo-default",
              provider: "VENMO",
              handle: "@sarah-chen",
              displayNote: "Primary Venmo",
              isDefault: true,
            },
            {
              id: "hdl-zelle",
              provider: "ZELLE",
              handle: "sarah@example.com",
              displayNote: "Chase Zelle",
              isDefault: false,
            },
          ],
          amountCents: 21540,
        },
      ];

      const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            id: "set-mh-1",
            groupId: "grp-cabin",
            payerId: "u-jordan",
            recipientId: "u-sarah",
            amountCents: 10000,
            currency: "USD",
            paymentRail: "CASH_APP",
            settlementHandleId: "hdl-cashapp",
            status: "CONFIRMED",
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
      expect(within(dialog).getByTestId("recipient-settlement-tag")).toHaveTextContent(
        "@sarah-chen",
      );
      expect(within(dialog).getByText("Primary Venmo")).toBeInTheDocument();
      expect(within(dialog).getByRole("link", { name: /Open Venmo/i })).toHaveAttribute(
        "href",
        expect.stringContaining("recipients=sarah-chen&amount=215.40"),
      );

      // Switch to Cash App handle via Settlement Handle switcher
      await user.click(within(dialog).getByRole("button", { name: /Settlement Handle/i }));
      await user.click(
        within(dialog).getByRole("option", { name: /Cash App · \$sarahchen/i }),
      );
      expect(within(dialog).getByTestId("recipient-settlement-tag")).toHaveTextContent(
        "$sarahchen",
      );
      expect(within(dialog).getByRole("link", { name: /Open Cash App/i })).toHaveAttribute(
        "href",
        "https://cash.app/$sarahchen/215.40",
      );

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
          "/api/groups/grp-cabin/settlements",
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify({
              payer_id: "u-jordan",
              recipient_id: "u-sarah",
              amount_cents: 10000,
              payment_rail: "CASH_APP",
              settlement_handle_id: "hdl-cashapp",
            }),
          }),
        );
      });
      expect(onSettled).toHaveBeenCalledTimes(1);
    },
  );

  it("truncates long group name badge with max-w-50 so payer and recipient names do not collapse", () => {
    const longGroupDebt: SimplifiedDebtEdge[] = [
      {
        groupId: "grp-long",
        groupName: "Summer Mediterranean Villa & Yacht Charter 2026 Extended",
        currency: "USD",
        payerId: "u-sarah",
        payerName: "Sarah Johnson",
        recipientId: "u-max",
        recipientName: "Maximilian Vance",
        recipientInstantTag: null,
        amountCents: 25000,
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
    expect(within(dialog).getByTitle("Sarah Johnson")).toHaveClass("min-w-0", "truncate");
    expect(within(dialog).getByTitle("Maximilian Vance")).toHaveClass("min-w-0", "truncate");
  });
});
