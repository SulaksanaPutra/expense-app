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
let mockPathname = "/settings";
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
import { SettingsClient } from "@/app/(app)/settings/components/settings-client";
import { ExpensesClient } from "@/app/(app)/expenses/components/expenses-client";
import type { ExpenseResource } from "@/dto/expenses";
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { UserSettingResource } from "@/dto/user-settings";
import type { ShellUserResource } from "@/dto/shell";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";
import type { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import type { SettingsClientProps } from "@/app/(app)/settings/components/settings-client";

const originalFetch = globalThis.fetch;
const TS = "2026-11-28T10:00:00.000Z";

const PROFILE_SUMMARY: SettingsClientProps["profileSummary"] = {
  id: "u-alex",
  fullName: "Jordan Doe",
  email: "jordan.davis@fastmail.com",
  avatarUrl: null,
  displayCurrency: "USD",
  personalShareCapCents: 160_000,
};

const INITIAL_USER_SETTINGS: UserSettingResource = {
  userId: "u-alex",
  autoIncludeInExpenses: true,
  notificationPrefs: {
    newExpenseAdded: true,
    settlementRecorded: true,
    cycleCloseReminder: true,
    monthlySummaryDigest: false,
    smsNudgesOptIn: false,
    autoSettlementReminders: true,
    defaultSplitMethod: "EQUAL",
  },
  updatedAt: TS,
};

const EMPTY_ACCOUNT_STATUS: SettingsClientProps["accountStatus"] = {
  canDelete: true,
  balances: [],
  unsettledGroups: [],
};

const DEFAULT_SECURITY: SecuritySessionsResource = {
  sso: {
    googleConnected: false,
    email: PROFILE_SUMMARY.email,
    providerLabel: "Email & Magic Link",
    statusLabel: "Active",
    twoFactorEnforced: false,
  },
  passkeys: [],
  sessions: [],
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
    slug: "apt-4b-roommates",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    activeSplitCount: 1,
    members: [
      { id: "u-alex", fullName: "Jordan Doe", sharePercentage: 50 },
      { id: "u-elena", fullName: "Elena Rostova", sharePercentage: 50 },
    ],
  },
];

const SHELL_USER: ShellUserResource & { autoIncludeInExpenses?: boolean } = {
  id: "u-alex",
  fullName: "Jordan Doe",
  email: "jordan.davis@fastmail.com",
  displayCurrency: "USD",
  baseCurrency: "USD",
  personalShareCapCents: 160_000,
  autoIncludeInExpenses: true,
};

const EXPENSE_GROUPS: ExpensesClientProps["initialGroups"][number][] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b-roommates",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 400_000,
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      {
        userId: "u-alex",
        fullName: "Jordan Doe",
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

const SAMPLE_EXPENSES: ExpenseResource[] = [
  {
    id: "exp-1",
    groupId: "grp-apt4b",
    createdBy: "u-elena",
    paidBy: "u-elena",
    payer: {
      id: "u-elena",
      fullName: "Elena Rostova",
      email: "elena@example.com",
      avatarUrl: null,
    },
    description: "Monthly Rent",
    category: "Rent & Housing",
    expenseDate: "2026-11-05T12:00:00.000Z",
    amountCents: 160_000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 80_000 },
      { userId: "u-elena", shareCents: 80_000 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-11-05T12:00:00.000Z",
    updatedAt: "2026-11-05T12:00:00.000Z",
  },
];

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
  window.localStorage.clear();
});

beforeEach(() => {
  mockPathname = "/settings";
  mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

describe("Settings (/settings) v2 Core Cards UI", () => {
  it("renders v2 core cards and completely removes 500 MB quota ring, Simplify toggle, and SMS/phone-verify UI", () => {
    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={SHELL_USER}
        initialGroupId="grp-apt4b"
      >
        <SettingsClient
          profileSummary={PROFILE_SUMMARY}
          initialUserSettings={INITIAL_USER_SETTINGS}
          initialSettlementHandles={[]}
          accountStatus={EMPTY_ACCOUNT_STATUS}
          initialSecurity={DEFAULT_SECURITY}
          groupCount={4}
        />
      </AppShell>,
    );

    // Core v2 cards present
    expect(
      screen.getByRole("heading", { name: "Settings" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Profile & Identity" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", {
        name: "Split Defaults & Participation",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Notifications" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Data & Account" }),
    ).toBeInTheDocument();

    // 4 v2 notification switches + auto-include switch
    expect(
      screen.getByRole("switch", { name: /Auto-include me in new expenses/i }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("switch", { name: /New expense added/i }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("switch", { name: /Settlement recorded/i }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("switch", { name: /Cycle close reminder/i }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("switch", { name: /Monthly summary digest/i }),
    ).toHaveAttribute("aria-checked", "false");

    // Removed v1 UI surfaces MUST be completely absent
    expect(screen.queryByTestId("storage-quota-card")).not.toBeInTheDocument();
    expect(screen.queryByText(/500 MB/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /Simplify Group Debts/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("switch", { name: /Allow SMS settlement nudges/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Verify Phone/i }),
    ).not.toBeInTheDocument();
  });

  it("discards unsaved edits back to last saved snapshot", async () => {
    const user = userEvent.setup();
    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={SHELL_USER}
        initialGroupId="grp-apt4b"
      >
        <SettingsClient
          profileSummary={PROFILE_SUMMARY}
          initialUserSettings={INITIAL_USER_SETTINGS}
          initialSettlementHandles={[]}
          accountStatus={EMPTY_ACCOUNT_STATUS}
          initialSecurity={DEFAULT_SECURITY}
          groupCount={4}
        />
      </AppShell>,
    );

    const discardBtn = screen.getByRole("button", { name: "Discard Changes" });
    const saveBtn = screen.getByRole("button", { name: "Save Changes" });
    expect(discardBtn).toBeDisabled();
    expect(saveBtn).toBeDisabled();

    const digestSwitch = screen.getByRole("switch", {
      name: /Monthly summary digest/i,
    });
    await user.click(digestSwitch);
    expect(digestSwitch).toHaveAttribute("aria-checked", "true");
    expect(discardBtn).toBeEnabled();
    expect(saveBtn).toBeEnabled();

    await user.click(discardBtn);

    expect(digestSwitch).toHaveAttribute("aria-checked", "false");
    expect(discardBtn).toBeDisabled();
    expect(saveBtn).toBeDisabled();
    expect(screen.getByText(/Changes discarded/i)).toBeInTheDocument();
  });

  it(
    "saves v2 user settings fields and syncs to Expenses consumer view",
    { timeout: 20000 },
    async () => {
      const user = userEvent.setup();
      const updatedSettings: UserSettingResource = {
        ...INITIAL_USER_SETTINGS,
        autoIncludeInExpenses: false,
        notificationPrefs: {
          ...INITIAL_USER_SETTINGS.notificationPrefs,
          newExpenseAdded: true,
          settlementRecorded: false,
          cycleCloseReminder: true,
          monthlySummaryDigest: true,
        },
      };

      const fetchStub = vi.fn<typeof fetch>(async (input) => {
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
        if (url.startsWith("/api/expenses")) {
          const summary: ReturnType<typeof computeExpensesKpiSummary> = {
            totalGroupExpensesCents: 160_000,
            previousCycleExpensesCents: 0,
            momDeltaPercent: null,
            transactionCount: 1,
            activeMemberCount: 2,
            personalShareCents: 80_000,
            personalShareOfTotalPercent: 50,
            personalShareCapCents: 200_000,
            personalCapPercent: 40,
            unsettledTotalCents: 80_000,
            pendingItemsCount: 1,
            pendingPeerCount: 1,
            youOweCount: 1,
            youOwePeerCount: 1,
            youOweCents: 80_000,
            owedToYouCount: 0,
            owedToYouCents: 0,
            netSettlementCents: -80_000,
            operationalBudgetCents: 400_000,
            budgetUtilizationPercent: 40,
            displayCurrency: "USD",
            hasMixedCurrencies: false,
            isFxRolledUp: false,
            nextSettlementDateIso: "2026-12-01",
            nextSettlementDateLabel: "Dec 1, 2026",
            categoryTotals: [
              {
                category: "Rent & Housing",
                amountCents: 160_000,
                transactionCount: 1,
              },
            ],
          };
          return new Response(
            JSON.stringify({
              data: SAMPLE_EXPENSES,
              meta: {
                summary,
                categoryBreakdown: [
                  {
                    category: "Rent & Housing",
                    amountCents: 160_000,
                    count: 1,
                    sharePercent: 100,
                  },
                ],
                peerBalances: [],
                simplifiedDebts: [],
                settlements: [],
                billingCycles: [],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.startsWith("/api/settings/user")) {
          return new Response(JSON.stringify({ data: updatedSettings }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        if (
          url.includes("/cycle-summaries") &&
          url.includes("cycleSlug=2026-11")
        ) {
          return new Response(
            JSON.stringify({
              data: [
                {
                  groupId: "grp-apt4b",
                  cycleSlug: "2026-11",
                  currency: "USD",
                  totalExpensesCents: 160_000,
                  transactionCount: 1,
                  operationalBudgetCents: 400_000,
                  memberTotals: [
                    {
                      userId: "u-alex",
                      paidCents: 160_000,
                      shareCents: 80_000,
                      netCents: 80_000,
                    },
                    {
                      userId: "u-elena",
                      paidCents: 0,
                      shareCents: 80_000,
                      netCents: -80_000,
                    },
                  ],
                  categoryTotals: [
                    {
                      category: "Rent & Housing",
                      amountCents: 160_000,
                      transactionCount: 1,
                    },
                  ],
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return emptyCollectionResponse();
      });
      globalThis.fetch = fetchStub as unknown as typeof fetch;

      function HarnessWrapper() {
        const [showExpenses, setShowExpenses] = React.useState(false);
        return (
          <AppShell
            groups={SHELL_GROUPS}
            user={SHELL_USER}
            initialGroupId="grp-apt4b"
          >
            <button type="button" onClick={() => setShowExpenses(true)}>
              Switch To Consumers
            </button>
            {showExpenses ? (
              <ExpensesClient
                currentUserId="u-alex"
                userBaseCurrency="USD"
                personalShareCapCents={200_000}
                initialGroups={EXPENSE_GROUPS}
                initialExpenses={SAMPLE_EXPENSES}
                initialSettlements={[]}
                initialBillingCycles={[]}
              />
            ) : (
              <SettingsClient
                profileSummary={PROFILE_SUMMARY}
                initialUserSettings={INITIAL_USER_SETTINGS}
                initialSettlementHandles={[]}
                accountStatus={EMPTY_ACCOUNT_STATUS}
                initialSecurity={DEFAULT_SECURITY}
                groupCount={1}
              />
            )}
          </AppShell>
        );
      }

      render(<HarnessWrapper />);

      await user.click(
        screen.getByRole("switch", {
          name: /Auto-include me in new expenses/i,
        }),
      );
      await user.click(
        screen.getByRole("switch", { name: /Settlement recorded/i }),
      );
      await user.click(
        screen.getByRole("switch", { name: /Monthly summary digest/i }),
      );

      await user.click(screen.getByRole("button", { name: "Save Changes" }));

      await waitFor(() => {
        const settingsCalls = fetchStub.mock.calls.filter(([u]) =>
          String(u).startsWith("/api/settings/user"),
        );
        expect(settingsCalls).toHaveLength(1);
      });

      const settingsCalls = fetchStub.mock.calls.filter(([u]) =>
        String(u).startsWith("/api/settings/user"),
      );
      const [, init] = settingsCalls[0];
      const sentBody = JSON.parse(String(init?.body));
      expect(sentBody).toMatchObject({
        autoIncludeInExpenses: false,
        notificationPrefs: {
          newExpenseAdded: true,
          settlementRecorded: false,
          cycleCloseReminder: true,
          monthlySummaryDigest: true,
        },
      });
      expect(screen.getByText("Settings saved")).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Switch To Consumers" }),
      );
      const personalShareCard = screen.getByTestId("kpi-personal-share");
      await waitFor(() => {
        expect(personalShareCard).toHaveTextContent("$800.00");
      });
    },
  );

  it("blocks Delete Account inside Data & Account when a non-zero group balance exists", async () => {
    const user = userEvent.setup();
    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={SHELL_USER}
        initialGroupId="grp-apt4b"
      >
        <SettingsClient
          profileSummary={PROFILE_SUMMARY}
          initialUserSettings={INITIAL_USER_SETTINGS}
          initialSettlementHandles={[]}
          accountStatus={{
            canDelete: false,
            balances: [
              {
                groupId: "grp-apt4b",
                groupName: "Apt 4B Roommates",
                groupStatus: "ACTIVE",
                baseCurrency: "USD",
                memberStatus: "ACTIVE",
                role: "ADMIN",
                balanceCents: -4500,
              },
            ],
            unsettledGroups: [
              {
                groupId: "grp-apt4b",
                groupName: "Apt 4B Roommates",
                groupStatus: "ACTIVE",
                baseCurrency: "USD",
                memberStatus: "ACTIVE",
                role: "ADMIN",
                balanceCents: -4500,
              },
            ],
          }}
          initialSecurity={DEFAULT_SECURITY}
          groupCount={1}
        />
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: "Delete Account" }));
    const dialog = screen.getByRole("dialog", {
      name: "Delete LedgerSplit Account?",
    });
    expect(within(dialog).getByText("Action Blocked")).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Delete Account" }),
    ).toBeDisabled();
  });

  it("shows provider-aware auth copy for email/magic-link vs Google SSO users", () => {
    const { rerender } = render(
      <AppShell
        groups={SHELL_GROUPS}
        user={SHELL_USER}
        initialGroupId="grp-apt4b"
      >
        <SettingsClient
          profileSummary={PROFILE_SUMMARY}
          initialUserSettings={INITIAL_USER_SETTINGS}
          initialSettlementHandles={[]}
          accountStatus={EMPTY_ACCOUNT_STATUS}
          initialSecurity={DEFAULT_SECURITY}
          groupCount={1}
        />
      </AppShell>,
    );

    expect(screen.getByText("Verified account email")).toBeInTheDocument();
    expect(
      screen.queryByText("Managed via Google SSO"),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Email & Magic Link")).toBeInTheDocument();
    expect(screen.queryByText("Google Workspace SSO")).not.toBeInTheDocument();

    rerender(
      <AppShell
        groups={SHELL_GROUPS}
        user={SHELL_USER}
        initialGroupId="grp-apt4b"
      >
        <SettingsClient
          profileSummary={PROFILE_SUMMARY}
          initialUserSettings={INITIAL_USER_SETTINGS}
          initialSettlementHandles={[]}
          accountStatus={EMPTY_ACCOUNT_STATUS}
          groupCount={1}
          initialSecurity={{
            sso: {
              googleConnected: true,
              email: PROFILE_SUMMARY.email,
              providerLabel: "Google Workspace SSO",
              statusLabel: "Active",
              twoFactorEnforced: true,
            },
            passkeys: [],
            sessions: [],
          }}
        />
      </AppShell>,
    );

    expect(screen.getByText("Managed via Google SSO")).toBeInTheDocument();
    expect(screen.getByText("Google Workspace SSO")).toBeInTheDocument();
  });
});
