// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const refreshMock = vi.fn();
const replaceMock = vi.fn();
const pushMock = vi.fn();
let mockPathname = "/dashboard";
let mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    refresh: refreshMock,
    replace: replaceMock,
    push: pushMock,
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

import { DashboardClient } from "@/app/(app)/dashboard/components/dashboard-client";
import { AppShell } from "@/components/shell/app-shell";
import { SplitGroupsClient } from "@/app/(app)/split-groups/components/split-groups-client";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource as ReminderCooldownInfo } from "@/dto/reminders";
import type { DashboardClientProps } from "@/app/(app)/dashboard/components/dashboard-client";
import type { SplitGroupsClientProps } from "@/app/(app)/split-groups/components/split-groups-client";

const originalFetch = globalThis.fetch;
const TS = "2026-11-27T12:00:00.000Z";

function stubFetch(...responses: Response[]) {
  let idx = 0;
  const fn = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (url.startsWith("/api/realtime/events")) {
      return new Response(
        JSON.stringify({
          data: {
            cursor: "2026-11-27T00:00:00.000Z",
            notifications: [],
            unreadCount: 0,
            ledgerUpdatedAt: null,
            hasChanges: false,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    if (method === "GET") {
      const groupDebtsMatch = url.match(/^\/api\/groups\/([^/?]+)\/debts/);
      if (groupDebtsMatch) {
        const groupId = decodeURIComponent(groupDebtsMatch[1]);
        return new Response(
          JSON.stringify({
            data: INITIAL_DEBTS.filter((d) => d.groupId === groupId),
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        );
      }
      if (url.startsWith("/api/debts") || url.startsWith("/api/group-debts")) {
        return new Response(JSON.stringify({ data: INITIAL_DEBTS }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("/api/expenses")) {
        return new Response(JSON.stringify({ data: EXPENSES }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.startsWith("/api/reminders")) {
        return new Response(JSON.stringify({ error: "ignored" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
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
    activeSplitCount: 1,
    members: [
      { id: "u-alex", fullName: "Alex Rivera" },
      { id: "u-elena", fullName: "Elena Rostova" },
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
      { id: "u-marcus", fullName: "Marcus Vance" },
    ],
  },
];

const GROUPS: NonNullable<DashboardClientProps["initialGroups"]>[number][] = [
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
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      { userId: "u-alex", fullName: "Alex Rivera", status: "ACTIVE" },
      { userId: "u-elena", fullName: "Elena Rostova", status: "ACTIVE" },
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
      { userId: "u-marcus", fullName: "Marcus Vance", status: "ACTIVE" },
    ],
  },
];

const EXPENSES: ExpenseResource[] = [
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
    description: "Groceries",
    category: "Groceries & Food",
    expenseDate: "2026-11-10T12:00:00.000Z",
    amountCents: 8000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 4000 },
      { userId: "u-elena", shareCents: 4000 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-11-10T12:00:00.000Z",
    updatedAt: "2026-11-10T12:00:00.000Z",
  },
  {
    id: "exp-2",
    groupId: "grp-tahoe",
    createdBy: "u-alex",
    paidBy: "u-alex",
    payer: {
      id: "u-alex",
      fullName: "Alex Rivera",
      email: "alex@example.com",
      avatarUrl: null,
    },
    description: "Lift Passes",
    category: "Entertainment",
    expenseDate: "2026-11-12T12:00:00.000Z",
    amountCents: 5000,
    currency: "USD",
    splitMethod: "EQUAL",
    splitBreakdown: [
      { userId: "u-alex", shareCents: 2500 },
      { userId: "u-marcus", shareCents: 2500 },
    ],
    receiptUrl: null,
    isLocked: false,
    createdAt: "2026-11-12T12:00:00.000Z",
    updatedAt: "2026-11-12T12:00:00.000Z",
  },
];

const INITIAL_DEBTS: GroupDebtResource[] = [
  {
    id: "debt-elena-alex",
    groupId: "grp-apt4b",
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
    amountCents: 4000,
    updatedAt: TS,
  },
  {
    id: "debt-marcus-alex",
    groupId: "grp-tahoe",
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
    amountCents: 2500,
    updatedAt: TS,
  },
];

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

beforeEach(() => {
  mockPathname = "/dashboard";
  mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");
  refreshMock.mockReset();
  replaceMock.mockReset();
  pushMock.mockReset();
});

describe("Reminder Pills & 24h Cooldown UI", () => {
  it("dispatches single Remind and batch Send N reminders, then disables pills with Reminded · Xh left", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const elenaCooldown: ReminderCooldownInfo = {
      groupId: "grp-apt4b",
      debtorId: "u-elena",
      creditorId: "u-alex",
      channel: "PUSH",
      sentAt: new Date(now).toISOString(),
      nextAllowedAt: new Date(now + 24 * 3_600_000).toISOString(),
      remainingMs: 24 * 3_600_000,
      remainingHours: 24,
    };
    const marcusCooldown: ReminderCooldownInfo = {
      groupId: "grp-tahoe",
      debtorId: "u-marcus",
      creditorId: "u-alex",
      channel: "SMS",
      sentAt: new Date(now).toISOString(),
      nextAllowedAt: new Date(now + 24 * 3_600_000).toISOString(),
      remainingMs: 24 * 3_600_000,
      remainingHours: 24,
    };

    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: {
            reminderId: "rem-elena",
            channel: "PUSH",
            deliveryMode: "push",
            sentAt: elenaCooldown.sentAt,
            cooldown: elenaCooldown,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
      new Response(
        JSON.stringify({
          data: {
            reminderId: "rem-marcus",
            channel: "SMS",
            deliveryMode: "sms",
            sentAt: marcusCooldown.sentAt,
            cooldown: marcusCooldown,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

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
          initialExpenses={EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={GROUPS}
          initialDebts={INITIAL_DEBTS}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialReminderCooldowns={[]}
        />
      </AppShell>,
    );

    const elenaRemindBtn = screen.getByTestId(
      "remind-peer-btn-grp-apt4b-u-elena",
    );
    expect(elenaRemindBtn).toBeEnabled();
    expect(elenaRemindBtn).toHaveTextContent("Remind");

    // Click single Remind for Elena (Push fallback)
    await user.click(elenaRemindBtn);

    await waitFor(() => {
      expect(elenaRemindBtn).toBeDisabled();
    });
    expect(elenaRemindBtn).toHaveTextContent("Reminded · 24h left");
    expect(screen.getByText("Push reminder sent")).toBeInTheDocument();

    // Click single Remind for Marcus (SMS)
    const marcusRemindBtn = screen.getByTestId(
      "remind-peer-btn-grp-tahoe-u-marcus",
    );
    expect(marcusRemindBtn).toBeEnabled();
    await user.click(marcusRemindBtn);

    await waitFor(() => {
      expect(marcusRemindBtn).toBeDisabled();
    });
    expect(marcusRemindBtn).toHaveTextContent("Reminded · 24h left");

    const reminderCalls = fetchStub.mock.calls.filter(
      ([u, init]) =>
        String(u) === "/api/reminders" &&
        (init?.method ?? "GET").toUpperCase() === "POST",
    );
    expect(reminderCalls).toHaveLength(2);
    expect(reminderCalls[0]?.[0]).toBe("/api/reminders");
    expect(reminderCalls[0]?.[1]).toEqual(
      expect.objectContaining({ method: "POST" }),
    );
    expect(reminderCalls[1]?.[0]).toBe("/api/reminders");
    expect(reminderCalls[1]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          groupId: "grp-tahoe",
          debtorId: "u-marcus",
          amountCents: 2500,
        }),
      }),
    );
  });

  it("renders pre-existing SSR cooldowns and syncs UI when API rejects with 429", async () => {
    const user = userEvent.setup();
    const now = Date.now();
    const initialCooldowns: ReminderCooldownInfo[] = [
      {
        groupId: "grp-apt4b",
        debtorId: "u-elena",
        creditorId: "u-alex",
        channel: "PUSH",
        sentAt: new Date(now - 7 * 3_600_000).toISOString(),
        nextAllowedAt: new Date(now + 17 * 3_600_000).toISOString(),
        remainingMs: 17 * 3_600_000,
        remainingHours: 17,
      },
    ];

    stubFetch(
      new Response(
        JSON.stringify({
          error:
            "Reminder already sent within the last 24 hours (19h remaining).",
          code: "REMINDER_COOLDOWN",
          details: {
            remainingHours: 19,
            cooldown: {
              id: "rem-marcus-ssr",
              groupId: "grp-tahoe",
              debtorId: "u-marcus",
              creditorId: "u-alex",
              channel: "SMS",
              sentAt: new Date(now - 5 * 3_600_000).toISOString(),
              nextAllowedAt: new Date(now + 19 * 3_600_000).toISOString(),
              remainingMs: 19 * 3_600_000,
              remainingHours: 19,
            },
          },
        }),
        { status: 429, headers: { "Content-Type": "application/json" } },
      ),
    );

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
          initialExpenses={EXPENSES}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={GROUPS}
          initialDebts={INITIAL_DEBTS}
          initialSettlements={[]}
          initialBillingCycles={[]}
          initialReminderCooldowns={initialCooldowns}
        />
      </AppShell>,
    );

    const elenaRemindBtn = screen.getByTestId(
      "remind-peer-btn-grp-apt4b-u-elena",
    );
    expect(elenaRemindBtn).toBeDisabled();
    expect(elenaRemindBtn).toHaveTextContent("Reminded · 17h left");

    const marcusRemindBtn = screen.getByTestId(
      "remind-peer-btn-grp-tahoe-u-marcus",
    );
    expect(marcusRemindBtn).toBeEnabled();
    await user.click(marcusRemindBtn);

    await waitFor(() => {
      expect(marcusRemindBtn).toBeDisabled();
    });
    expect(marcusRemindBtn).toHaveTextContent("Reminded · 19h left");
    expect(screen.getByText("Reminder cooldown active")).toBeInTheDocument();
  });

  it("wires Remind pill with 24h cooldown on Split Groups Spotlight member cards", async () => {
    mockPathname = "/split-groups";
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-11");
    const user = userEvent.setup();
    const now = Date.now();

    stubFetch(
      new Response(
        JSON.stringify({
          data: {
            reminderId: "rem-elena-sg",
            channel: "SMS",
            deliveryMode: "sms",
            sentAt: new Date(now).toISOString(),
            cooldown: {
              id: "rem-elena-sg",
              groupId: "grp-apt4b",
              debtorId: "u-elena",
              creditorId: "u-alex",
              channel: "SMS",
              sentAt: new Date(now).toISOString(),
              nextAllowedAt: new Date(now + 24 * 3_600_000).toISOString(),
              remainingMs: 24 * 3_600_000,
              remainingHours: 24,
            },
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    const pageData: SplitGroupsClientProps["initialData"] = {
      cycleSlug: "2026-11",
      loadError: null,
      archivedGroups: [],
      reminderCooldowns: [],
      activeGroups: [
        {
          id: "grp-apt4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b",
          groupType: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: 300000,
          billingCycleAnchorDay: 1,
          cycleResetDay: 1,
          autoSettleOnReset: true,
          allowAnyMemberAddExpense: true,
          requireReceiptOver100: false,
          sendCycleCloseReminders: true,
          tripAutoArchiveEnabled: false,
          tripAutoArchiveDays: 14,
          residentialLeasePromptEnabled: true,
          zeroBalanceSince: null,
          leasePromptSnoozedUntil: null,
          archivedAt: null,
          archivedBy: null,
          inviteToken: "tok-apt4b",
          inviteTokenVersion: 1,
          createdBy: "u-alex",
          createdAt: TS,
          updatedAt: TS,
          cycleTurnoverCents: 8000,
          totalSettledCents: 0,
          userNetLedgerCents: 4000,
          isFullySettled: false,
          currentUserRole: "ADMIN",
          debts: [],
          members: [
            {
              groupId: "grp-apt4b",
              userId: "u-alex",
              user: {
                id: "u-alex",
                fullName: "Alex Rivera",
                email: "alex@example.com",
                avatarUrl: null,
              },
              role: "ADMIN",
              status: "ACTIVE",
              sharePercentage: 50,
              shareUnits: 1,
              joinedAt: TS,
              balanceCents: 4000,
              paidThisPeriodCents: 8000,
              shareThisPeriodCents: 4000,
              isCurrentUser: true,
              isGuest: false,
            },
            {
              groupId: "grp-apt4b",
              userId: "u-elena",
              user: {
                id: "u-elena",
                fullName: "Elena Rostova",
                email: "elena@example.com",
                avatarUrl: null,
              },
              role: "MEMBER",
              status: "ACTIVE",
              sharePercentage: 50,
              shareUnits: 1,
              joinedAt: TS,
              balanceCents: -4000,
              paidThisPeriodCents: 0,
              shareThisPeriodCents: 4000,
              isCurrentUser: false,
              isGuest: false,
            },
          ],
        },
      ],
    };

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <SplitGroupsClient initialData={pageData} defaultCurrency="USD" />
      </AppShell>,
    );

    const remindBtn = screen.getByTestId("split-group-remind-u-elena");
    expect(remindBtn).toBeEnabled();
    expect(remindBtn).toHaveTextContent("Remind");

    await user.click(remindBtn);

    await waitFor(() => {
      expect(remindBtn).toBeDisabled();
    });
    expect(remindBtn).toHaveTextContent("Reminded · 24h");
    expect(screen.getByText("SMS reminder sent")).toBeInTheDocument();
  });
});
