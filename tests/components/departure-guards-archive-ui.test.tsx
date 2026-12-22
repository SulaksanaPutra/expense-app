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
let mockPathname = "/split-groups";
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

import { AccountDangerZone } from "@/app/(app)/settings/components/account-danger-zone";
import { AppShell } from "@/components/shell/app-shell";
import { SplitGroupsClient } from "@/app/(app)/split-groups/components/split-groups-client";
import type { UserResource } from "@/dto/users";
import type { ShellUserResource } from "@/dto/shell";
import type { SplitGroupsClientProps } from "@/app/(app)/split-groups/components/split-groups-client";

const USERS: Record<string, UserResource> = {
  "usr-1": {
    id: "usr-1",
    fullName: "Alex Rivera",
    email: "alex@example.com",
    avatarUrl: null,
  },
  "usr-2": {
    id: "usr-2",
    fullName: "Elena Rostova",
    email: "elena@example.com",
    avatarUrl: null,
  },
  "usr-3": {
    id: "usr-3",
    fullName: "Marcus Vance",
    email: "marcus@example.com",
    avatarUrl: null,
  },
};

function toShellGroupSummary(
  group: SplitGroupsClientProps["initialData"]["activeGroups"][number],
): ReturnType<typeof composeShellState>["groups"][number] & {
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
} {
  return {
    id: group.id,
    name: group.name,
    slug: group.slug,
    groupType: group.groupType,
    category: group.category,
    status: group.status,
    baseCurrency: group.baseCurrency,
    splitMode: group.splitMode,
    allowAnyMemberAddExpense: group.allowAnyMemberAddExpense,
    requireReceiptOver100: group.requireReceiptOver100,
    currentUserRole: group.currentUserRole,
    activeSplitCount: group.members.length,
    members: group.members.map((m) => ({
      id: m.userId,
      fullName: m.user.fullName,
      email: m.user.email,
      avatarUrl: m.user.avatarUrl,
      sharePercentage: m.sharePercentage,
      shareUnits: m.shareUnits,
    })),
  };
}

const CURRENT_USER: ShellUserResource = {
  id: "usr-1",
  fullName: "Alex Rivera",
  email: "alex@example.com",
};

const TS = "2026-10-01T00:00:00.000Z";

const ACTIVE_GROUPS_FIXTURE: SplitGroupsClientProps["initialData"]["activeGroups"][number][] =
  [
    {
      id: "grp-apt-4b",
      name: "Apt 4B Roommates",
      slug: "apt-4b",
      groupType: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      baseCurrency: "USD",
      splitMode: "EQUAL",
      operationalBudgetCents: 450000,
      billingCycleAnchorDay: 1,
      cycleResetDay: 1,
      autoSettleOnReset: true,
      allowAnyMemberAddExpense: true,
      requireReceiptOver100: false,
      sendCycleCloseReminders: true,
      tripAutoArchiveEnabled: true,
      tripAutoArchiveDays: 14,
      residentialLeasePromptEnabled: true,
      zeroBalanceSince: null,
      leasePromptSnoozedUntil: null,
      archivedAt: null,
      archivedBy: null,
      inviteToken: "token-apt4b",
      inviteTokenVersion: 1,
      createdBy: "usr-1",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 20000,
      totalSettledCents: 0,
      userNetLedgerCents: 10000,
      isFullySettled: false,
      currentUserRole: "ADMIN",
      debts: [
        {
          id: "debt-1",
          groupId: "grp-apt-4b",
          payerId: "usr-2",
          payer: USERS["usr-2"],
          recipientId: "usr-1",
          recipient: USERS["usr-1"],
          amountCents: 10000,
          currency: "USD",
          updatedAt: TS,
        },
      ],
      members: [
        {
          groupId: "grp-apt-4b",
          userId: "usr-1",
          user: USERS["usr-1"],
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 20000,
          shareThisPeriodCents: 10000,
          balanceCents: 10000,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-2",
          user: USERS["usr-2"],
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 0,
          shareThisPeriodCents: 10000,
          balanceCents: -10000,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
    },
    {
      id: "grp-settled",
      name: "Coffee Club",
      slug: "coffee-club",
      groupType: "RECURRING",
      category: "DINING",
      status: "ACTIVE",
      baseCurrency: "USD",
      splitMode: "EQUAL",
      operationalBudgetCents: null,
      billingCycleAnchorDay: 1,
      cycleResetDay: 1,
      autoSettleOnReset: true,
      allowAnyMemberAddExpense: true,
      requireReceiptOver100: false,
      sendCycleCloseReminders: true,
      tripAutoArchiveEnabled: true,
      tripAutoArchiveDays: 14,
      residentialLeasePromptEnabled: false,
      zeroBalanceSince: null,
      leasePromptSnoozedUntil: null,
      archivedAt: null,
      archivedBy: null,
      inviteToken: "token-coffee",
      inviteTokenVersion: 1,
      createdBy: "usr-3",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 0,
      totalSettledCents: 0,
      userNetLedgerCents: 0,
      isFullySettled: true,
      currentUserRole: "MEMBER",
      debts: [],
      members: [
        {
          groupId: "grp-settled",
          userId: "usr-1",
          user: USERS["usr-1"],
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 0,
          shareThisPeriodCents: 0,
          balanceCents: 0,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-settled",
          userId: "usr-3",
          user: USERS["usr-3"],
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 0,
          shareThisPeriodCents: 0,
          balanceCents: 0,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
    },
  ];

const ARCHIVED_GROUP_FIXTURE: SplitGroupsClientProps["initialData"]["activeGroups"][number] =
  {
    id: "grp-italy",
    name: "Summer Italy 2025",
    slug: "summer-italy",
    groupType: "TRIP",
    category: "TRIP",
    status: "ARCHIVED",
    baseCurrency: "EUR",
    splitMode: "EQUAL",
    operationalBudgetCents: null,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    autoSettleOnReset: true,
    allowAnyMemberAddExpense: true,
    requireReceiptOver100: false,
    sendCycleCloseReminders: true,
    tripAutoArchiveEnabled: true,
    tripAutoArchiveDays: 14,
    residentialLeasePromptEnabled: false,
    zeroBalanceSince: "2025-09-01T00:00:00.000Z",
    leasePromptSnoozedUntil: null,
    archivedAt: "2025-09-16T00:00:00.000Z",
    archivedBy: "usr-1",
    inviteToken: "token-italy",
    inviteTokenVersion: 1,
    createdBy: "usr-1",
    createdAt: TS,
    updatedAt: TS,
    cycleTurnoverCents: 0,
    totalSettledCents: 0,
    userNetLedgerCents: 0,
    isFullySettled: true,
    currentUserRole: "ADMIN",
    debts: [],
    members: [
      {
        groupId: "grp-italy",
        userId: "usr-1",
        user: USERS["usr-1"],
        role: "ADMIN",
        status: "ACTIVE",
        sharePercentage: 100,
        shareUnits: 1,
        joinedAt: TS,
        paidThisPeriodCents: 0,
        shareThisPeriodCents: 0,
        balanceCents: 0,
        isCurrentUser: true,
        isGuest: false,
      },
    ],
  };

function renderSplitGroups(
  overrides?: Partial<SplitGroupsClientProps["initialData"]>,
) {
  const pageData: SplitGroupsClientProps["initialData"] = {
    activeGroups: ACTIVE_GROUPS_FIXTURE,
    archivedGroups: [ARCHIVED_GROUP_FIXTURE],
    cycleSlug: "2026-11",
    reminderCooldowns: [],
    loadError: null,
    ...overrides,
  };
  return render(
    <AppShell
      groups={pageData.activeGroups.map(toShellGroupSummary)}
      user={CURRENT_USER}
    >
      <SplitGroupsClient initialData={pageData} defaultCurrency="USD" />
    </AppShell>,
  );
}

beforeEach(() => {
  mockPathname = "/split-groups";
  mockSearchParams = new URLSearchParams("cycle=2026-11");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
});

describe("Departure Guards, Archive Rules & Read-Only Archived Ledgers UI", () => {
  it(
    "blocks self-leave via ConfirmDialog with formatted unpaid balance when net_balance_cents != 0 and allows leaving when $0.00",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup({ delay: null });
      const fetchSpy = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input) => {
          const url = String(input);
          if (url === "/api/group-members/usr-1?groupId=grp-settled") {
            return new Response(
              JSON.stringify({
                data: {
                  groupId: "grp-settled",
                  groupName: "Coffee Club",
                  groupStatus: "ACTIVE",
                  remainingActiveCount: 1,
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(JSON.stringify({ error: "ignored" }), {
            status: 404,
            headers: { "Content-Type": "application/json" },
          });
        });

      renderSplitGroups();

      await user.click(
        screen.getByRole("tab", { name: "Split Rules & Invite" }),
      );
      await user.click(screen.getByRole("button", { name: "Leave Group" }));

      const blockedDialog = screen.getByRole("dialog", {
        name: "Leave Apt 4B Roommates",
      });
      expect(
        within(blockedDialog).getByText("Action Blocked"),
      ).toBeInTheDocument();
      expect(
        within(blockedDialog).getByText(/\$100\.00 \(owed to you\)/i),
      ).toBeInTheDocument();
      expect(
        within(blockedDialog).getByRole("button", { name: "Leave Group" }),
      ).toBeDisabled();

      await user.click(
        within(blockedDialog).getByRole("button", { name: "Cancel" }),
      );
      const mutationCalls = fetchSpy.mock.calls.filter(
        ([u, init]) =>
          !String(u).startsWith("/api/realtime/events") &&
          !String(u).startsWith("/api/groups?") &&
          !String(u).startsWith("/api/group-invites?") &&
          (init?.method ?? "GET") !== "GET",
      );
      expect(mutationCalls).toHaveLength(0);

      await user.click(screen.getByTestId("group-card-grp-settled"));
      await user.click(screen.getByRole("button", { name: "Leave Group" }));

      const allowedDialog = screen.getByRole("dialog", {
        name: "Leave Coffee Club",
      });
      const confirmLeaveBtn = within(allowedDialog).getByRole("button", {
        name: "Leave Group",
      });
      expect(confirmLeaveBtn).not.toBeDisabled();
      await user.click(confirmLeaveBtn);

      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/group-members/usr-1?groupId=grp-settled",
        expect.objectContaining({ method: "DELETE" }),
      );
      expect(
        screen.queryByTestId("group-card-grp-settled"),
      ).not.toBeInTheDocument();
    },
  );

  it("blocks Account Deletion on Settings via ConfirmDialog when unpaid balances exist and permits deletion when settled", async () => {
    const user = userEvent.setup({ delay: null });

    render(
      <AccountDangerZone
        balances={[
          {
            groupId: "grp-apt-4b",
            groupName: "Apt 4B Roommates",
            groupStatus: "ACTIVE",
            baseCurrency: "USD",
            memberStatus: "ACTIVE",
            role: "ADMIN",
            balanceCents: -8500,
          },
        ]}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Delete Account" }));
    const blockedDialog = screen.getByRole("dialog", {
      name: "Delete LedgerSplit Account?",
    });
    expect(
      within(blockedDialog).getByText("Action Blocked"),
    ).toBeInTheDocument();
    expect(
      within(blockedDialog).getByText(
        /Apt 4B Roommates: \$85\.00 \(you owe\)/i,
      ),
    ).toBeInTheDocument();
    expect(
      within(blockedDialog).getByRole("button", { name: "Delete Account" }),
    ).toBeDisabled();

    cleanup();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        if (url === "/api/account" && init?.method === "DELETE") {
          return new Response(
            JSON.stringify({ data: { deletedUserId: "usr-1" } }),
            {
              status: 200,
              headers: { "Content-Type": "application/json" },
            },
          );
        }
        if (
          url.startsWith("/api/group-balances") ||
          url.startsWith("/api/groups")
        ) {
          return new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          });
        }
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    const originalLocation = window.location;
    const assignMock = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...originalLocation, assign: assignMock },
    });

    try {
      render(
        <AccountDangerZone
          balances={[
            {
              groupId: "grp-settled",
              groupName: "Coffee Club",
              groupStatus: "ACTIVE",
              baseCurrency: "USD",
              memberStatus: "ACTIVE",
              role: "MEMBER",
              balanceCents: 0,
            },
          ]}
        />,
      );

      await user.click(screen.getByRole("button", { name: "Delete Account" }));
      const allowedDialog = screen.getByRole("dialog", {
        name: "Delete LedgerSplit Account?",
      });
      const confirmDeleteBtn = within(allowedDialog).getByRole("button", {
        name: "Delete Account",
      });
      expect(confirmDeleteBtn).not.toBeDisabled();
      await user.click(confirmDeleteBtn);

      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/groups?pageSize=100",
        expect.anything(),
      );
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/account",
        expect.objectContaining({ method: "DELETE" }),
      );
      expect(assignMock).toHaveBeenCalledWith("/login");
    } finally {
      Object.defineProperty(window, "location", {
        configurable: true,
        value: originalLocation,
      });
    }
  });

  it("allows ADMIN to remove a member with non-zero balance via ConfirmDialog, transitioning to FORMER_MEMBER", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url === "/api/group-members/usr-2?groupId=grp-apt-4b") {
          return new Response(
            JSON.stringify({
              data: {
                groupId: "grp-apt-4b",
                targetUserId: "usr-2",
                transition: "FORMER_MEMBER",
                netBalanceCents: -10000,
                groupStatus: "ACTIVE",
                memberShares: [
                  { userId: "usr-1", status: "ACTIVE", sharePercentage: 100 },
                  {
                    userId: "usr-2",
                    status: "FORMER_MEMBER",
                    sharePercentage: 0,
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "ignored" }), {
          status: 404,
          headers: { "Content-Type": "application/json" },
        });
      });

    renderSplitGroups();

    const spotlight = screen.getByTestId("spotlight-partition");
    await user.click(
      within(spotlight).getByRole("button", { name: "Remove Elena Rostova" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Remove Elena Rostova?",
    });
    expect(
      within(dialog).getByText(
        /transitions their membership to FORMER_MEMBER/i,
      ),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Mark as Former Member" }),
    );

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/group-members/usr-2?groupId=grp-apt-4b",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(within(spotlight).getByText("Former")).toBeInTheDocument();
    expect(
      within(spotlight).getByText("Excluded from new splits"),
    ).toBeInTheDocument();
  });

  it("supports Archive confirmation with unsettled balances, Archived view with Final Settlement History, Restore Group, and $0.00-gated Delete", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/groups/grp-apt-4b/archive" && method === "POST") {
          return new Response(
            JSON.stringify({
              data: {
                groupId: "grp-apt-4b",
                status: "ARCHIVED",
                archivedAt: "2026-11-26T12:00:00.000Z",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/groups/grp-apt-4b/restore" && method === "POST") {
          return new Response(
            JSON.stringify({
              data: {
                groupId: "grp-apt-4b",
                status: "ACTIVE",
                archivedAt: null,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/groups/grp-italy" && method === "DELETE") {
          return new Response(
            JSON.stringify({
              data: {
                groupId: "grp-italy",
                groupName: "Summer Italy 2025",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(JSON.stringify({ error: "ignored" }), {
          status: 404,
        });
      });

    renderSplitGroups();

    await user.click(
      screen.getByRole("button", { name: "Actions for Apt 4B Roommates" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Archive Group" }));
    const archiveConfirm = screen.getByRole("dialog", {
      name: "Archive Apt 4B Roommates?",
    });
    expect(
      within(archiveConfirm).getByText("Current Net Ledger"),
    ).toBeInTheDocument();
    expect(
      within(archiveConfirm).getByText(/\+\$100\.00 \(2 unsettled balances\)/i),
    ).toBeInTheDocument();

    await user.click(
      within(archiveConfirm).getByRole("button", { name: "Archive Group" }),
    );
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/groups/grp-apt-4b/archive",
      expect.objectContaining({ method: "POST" }),
    );
    expect(
      screen.getByRole("tab", { name: "Archived (2)" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Archived (2)" }));
    expect(
      screen.getByText(/Archived groups are read-only\. Restore any group/i),
    ).toBeInTheDocument();

    const historyTable = screen.getByTestId("final-settlement-history");
    expect(
      within(historyTable).getByText("Final Settlement History"),
    ).toBeInTheDocument();
    expect(within(historyTable).getByText("2 records")).toBeInTheDocument();

    const italyCard = screen.getByTestId("archived-group-card-grp-italy");
    expect(
      within(italyCard).getByText("Summer Italy 2025"),
    ).toBeInTheDocument();

    await user.click(
      within(italyCard).getByRole("button", { name: "View Ledger" }),
    );
    const spotlight = screen.getByTestId("spotlight-partition");
    expect(
      within(spotlight).getByText("Archived Group — Read-Only"),
    ).toBeInTheDocument();
    expect(
      within(spotlight).queryByRole("button", { name: "Log Expense" }),
    ).not.toBeInTheDocument();
    expect(
      within(spotlight).queryByRole("button", { name: "Leave Group" }),
    ).not.toBeInTheDocument();

    const aptCard = screen.getByTestId("archived-group-card-grp-apt-4b");
    await user.click(within(aptCard).getByRole("button", { name: "Delete" }));
    const blockedDeleteDialog = screen.getByRole("dialog", {
      name: "Delete Apt 4B Roommates?",
    });
    expect(
      within(blockedDeleteDialog).getByText("Action Blocked"),
    ).toBeInTheDocument();
    expect(
      within(blockedDeleteDialog).getByRole("button", { name: "Delete Group" }),
    ).toBeDisabled();
    await user.click(
      within(blockedDeleteDialog).getByRole("button", { name: "Cancel" }),
    );

    await user.click(within(italyCard).getByRole("button", { name: "Delete" }));
    const allowedDeleteDialog = screen.getByRole("dialog", {
      name: "Delete Summer Italy 2025?",
    });
    const confirmDeleteBtn = within(allowedDeleteDialog).getByRole("button", {
      name: "Delete Group",
    });
    expect(confirmDeleteBtn).not.toBeDisabled();
    await user.click(confirmDeleteBtn);
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/groups/grp-italy",
      expect.objectContaining({ method: "DELETE" }),
    );
    expect(
      screen.queryByTestId("archived-group-card-grp-italy"),
    ).not.toBeInTheDocument();

    await user.click(within(aptCard).getByRole("button", { name: "Restore" }));
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/groups/grp-apt-4b/restore",
      expect.objectContaining({ method: "POST" }),
    );
    await waitFor(() => {
      expect(
        screen.getByRole("tab", { name: "Active (2)" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByRole("tab", { name: "Archived (0)" }),
    ).toBeInTheDocument();
  });
});
