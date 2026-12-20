// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, within } from "@testing-library/react";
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

import { AppShell } from "@/components/shell/app-shell";
import { SplitGroupsClient } from "@/app/(app)/split-groups/components/split-groups-client";
import type { GroupAuditLogResource as GroupAuditLogEntry } from "@/dto/audit-logs";
import type { ShellUserResource } from "@/dto/shell";
import type { SplitGroupsClientProps } from "@/app/(app)/split-groups/components/split-groups-client";

const TS = "2026-11-01T00:00:00.000Z";
const originalFetch = globalThis.fetch;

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
    activeSplitCount: group.cycleTurnoverCents > 0 ? 1 : 0,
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

const INITIAL_AUDIT_LOGS: GroupAuditLogEntry[] = [
  {
    id: "audit-1",
    groupId: "grp-apt-4b",
    category: "GOVERNANCE",
    eventType: "MEMBER_JOINED",
    actorId: "usr-3",
    actor: {
      id: "usr-3",
      fullName: "Samira Patel",
      email: "samira@example.com",
      avatarUrl: null,
    },
    summary:
      "Samira Patel joined in PERCENTAGE mode (0% initial share; review required)",
    details: [
      "Assigned initial share: 0%",
      "Flagged group status as NEEDS_RATIO_UPDATE",
    ],
    createdAt: "2026-11-20T12:00:00.000Z",
  },
  {
    id: "audit-2",
    groupId: "grp-apt-4b",
    category: "RATIOS",
    eventType: "RATIOS_UPDATED",
    actorId: "usr-1",
    actor: {
      id: "usr-1",
      fullName: "Alex Rivera",
      email: "alex@example.com",
      avatarUrl: null,
    },
    summary: "Updated household split ratios (Custom Ratios)",
    details: [
      "Alex Rivera: 50% -> 60%",
      "Elena Rostova: 50% -> 40%",
      "Existing Expense.split_breakdown snapshots remain untouched.",
    ],
    createdAt: "2026-11-15T10:00:00.000Z",
  },
];

const GROUPS_FIXTURE: SplitGroupsClientProps["initialData"]["activeGroups"][number][] =
  [
    {
      id: "grp-apt-4b",
      name: "Apt 4B Roommates",
      slug: "apt-4b",
      groupType: "RESIDENTIAL",
      category: "HOME",
      status: "NEEDS_RATIO_UPDATE",
      baseCurrency: "USD",
      splitMode: "PERCENTAGE",
      operationalBudgetCents: 450000,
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
      inviteToken: "signed-token-v1",
      inviteTokenVersion: 1,
      createdBy: "usr-1",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 384250,
      totalSettledCents: 0,
      userNetLedgerCents: 46250,
      isFullySettled: false,
      currentUserRole: "ADMIN",
      auditLogs: INITIAL_AUDIT_LOGS,
      members: [
        {
          groupId: "grp-apt-4b",
          userId: "usr-1",
          user: {
            id: "usr-1",
            fullName: "Alex Rivera",
            email: "alex@example.com",
            avatarUrl: null,
          },
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 60,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 46250,
          paidThisPeriodCents: 238375,
          shareThisPeriodCents: 192125,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-2",
          user: {
            id: "usr-2",
            fullName: "Elena Rostova",
            email: "elena@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 40,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: -46250,
          paidThisPeriodCents: 145875,
          shareThisPeriodCents: 192125,
          isCurrentUser: false,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-3",
          user: {
            id: "usr-3",
            fullName: "Samira Patel",
            email: "samira@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 0,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 0,
          paidThisPeriodCents: 0,
          shareThisPeriodCents: 0,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
      debts: [
        {
          id: "debt-elena-alex",
          groupId: "grp-apt-4b",
          payerId: "usr-2",
          payer: {
            id: "usr-2",
            fullName: "Elena Rostova",
            email: "elena@example.com",
            avatarUrl: null,
          },
          recipientId: "usr-1",
          recipient: {
            id: "usr-1",
            fullName: "Alex Rivera",
            email: "alex@example.com",
            avatarUrl: null,
          },
          amountCents: 46250,
          currency: "USD",
          updatedAt: TS,
        },
      ],
    },
    {
      id: "grp-tahoe",
      name: "Tahoe Ski Cabin",
      slug: "tahoe-ski",
      groupType: "TRIP",
      category: "TRIP",
      status: "ACTIVE",
      baseCurrency: "USD",
      splitMode: "PERCENTAGE",
      operationalBudgetCents: null,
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
      inviteToken: "tahoe-token-v1",
      inviteTokenVersion: 1,
      createdBy: "usr-4",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 120000,
      totalSettledCents: 0,
      userNetLedgerCents: 0,
      isFullySettled: true,
      currentUserRole: "MEMBER",
      debts: [],
      auditLogs: [
        {
          id: "audit-tahoe-1",
          groupId: "grp-tahoe",
          category: "GOVERNANCE",
          eventType: "GROUP_CREATED",
          actorId: "usr-4",
          actor: {
            id: "usr-4",
            fullName: "Marcus Vance",
            email: "marcus@example.com",
            avatarUrl: null,
          },
          summary: "Created Tahoe Ski Cabin (TRIP) with Marcus Vance as Admin",
          details: ["Base currency: USD"],
          createdAt: "2026-11-01T09:00:00.000Z",
        },
      ],
      members: [
        {
          groupId: "grp-tahoe",
          userId: "usr-1",
          user: {
            id: "usr-1",
            fullName: "Alex Rivera",
            email: "alex@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 35,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 0,
          paidThisPeriodCents: 42000,
          shareThisPeriodCents: 42000,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-tahoe",
          userId: "usr-4",
          user: {
            id: "usr-4",
            fullName: "Marcus Vance",
            email: "marcus@example.com",
            avatarUrl: null,
          },
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 65,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 0,
          paidThisPeriodCents: 78000,
          shareThisPeriodCents: 78000,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
    },
  ];

function renderSplitGroups(
  groups: SplitGroupsClientProps["initialData"]["activeGroups"][number][] = GROUPS_FIXTURE,
) {
  const pageData: SplitGroupsClientProps["initialData"] = {
    activeGroups: groups,
    archivedGroups: [],
    cycleSlug: "2026-11",
    reminderCooldowns: [],
    loadError: null,
  };
  return render(
    <AppShell groups={groups.map(toShellGroupSummary)} user={CURRENT_USER}>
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
  globalThis.fetch = originalFetch;
});

describe("Spotlight Partition, ADMIN Edit Ratios Modal & Audit Log Drawer", () => {
  it("renders Spotlight Partition with Group Members Paid/Share/Net Position and Who Owes Whom transfers", () => {
    renderSplitGroups();

    const spotlight = screen.getByTestId("spotlight-partition");
    expect(
      within(spotlight).queryByText("GROUP MEMBERS (3)"),
    ).not.toBeInTheDocument();
    expect(within(spotlight).getAllByText("Paid:").length).toBe(3);
    expect(within(spotlight).getAllByText("Share:").length).toBe(3);
    expect(within(spotlight).getAllByText("Net Position").length).toBe(3);
    expect(within(spotlight).getByText("+$462.50")).toBeInTheDocument();
    expect(within(spotlight).getByText("-$462.50")).toBeInTheDocument();
    expect(within(spotlight).getByText("Settled")).toBeInTheDocument();
    expect(within(spotlight).getByText("Who Owes Whom")).toBeInTheDocument();
    expect(
      within(spotlight).getByText("1 transfer to zero balances"),
    ).toBeInTheDocument();
  });

  it("enforces view-only ratio display for MEMBER role and prevents saving changes", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url.startsWith("/api/groups?")) {
          return new Response(
            JSON.stringify({
              data: GROUPS_FIXTURE,
              meta: {
                archivedGroups: [],
                cycleSlug: "2026-11",
                reminderCooldowns: [],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ data: { notifications: [], hasChanges: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

    renderSplitGroups();

    // Switch to Tahoe Ski Cabin where current user is MEMBER
    await user.click(screen.getByTestId("group-card-grp-tahoe"));

    const spotlight = screen.getByTestId("spotlight-partition");
    expect(within(spotlight).getByText("View-only")).toBeInTheDocument();
    await user.click(
      within(spotlight).getByRole("tab", { name: "Split Rules & Invite" }),
    );
    expect(
      within(spotlight).queryByRole("button", { name: "Edit Ratios" }),
    ).not.toBeInTheDocument();

    // Save Rules CTA is hidden for MEMBER role and inline controls are disabled
    expect(
      within(spotlight).queryByRole("button", { name: "Save Rules" }),
    ).not.toBeInTheDocument();

    expect(
      within(spotlight).getByLabelText("Alex Rivera split percentage"),
    ).toBeDisabled();
    expect(
      within(spotlight).getByLabelText("Marcus Vance split percentage"),
    ).toBeDisabled();
    expect(
      within(spotlight).getByRole("radio", { name: "Equal" }),
    ).toBeDisabled();
    expect(
      within(spotlight).getByRole("radio", { name: "Exact" }),
    ).toBeDisabled();

    const nonBackgroundCalls = fetchSpy.mock.calls.filter(([url, init]) => {
      const u = String(url);
      return (
        !u.startsWith("/api/groups?") &&
        !u.startsWith("/api/realtime/events") &&
        !u.startsWith("/api/group-invites?") &&
        (init?.method ?? "GET") !== "GET"
      );
    });
    expect(nonBackgroundCalls).toHaveLength(0);
  });

  it("rejects totals != 100% in Edit Ratios modal and clears NEEDS_RATIO_UPDATE on valid ADMIN save while updating Audit Log", async () => {
    const user = userEvent.setup({ delay: null });
    const savedAuditEntry: GroupAuditLogEntry = {
      id: "audit-saved-1",
      groupId: "grp-apt-4b",
      category: "RATIOS",
      eventType: "NEEDS_RATIO_UPDATE_CLEARED",
      actorId: "usr-1",
      actor: {
        id: "usr-1",
        fullName: "Alex Rivera",
        email: "alex@example.com",
        avatarUrl: null,
      },
      summary: "Updated split ratios (Custom Ratios) and cleared review flag",
      details: [
        "Cleared NEEDS_RATIO_UPDATE flag -> Group status ACTIVE",
        "Alex Rivera: 60% -> 50%",
        "Elena Rostova: 40% -> 30%",
        "Samira Patel: 0% -> 20%",
        "Existing Expense.split_breakdown snapshots remain untouched.",
      ],
      createdAt: "2026-11-26T12:00:00.000Z",
    };

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url === "/api/groups/grp-apt-4b") {
          return new Response(
            JSON.stringify({
              data: {
                id: "grp-apt-4b",
                status: "ACTIVE",
                splitMode: "PERCENTAGE",
              },
              meta: {},
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.includes("/audit-log")) {
          return new Response(
            JSON.stringify({
              data: [savedAuditEntry, ...INITIAL_AUDIT_LOGS],
              meta: {},
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url.startsWith("/api/groups?")) {
          return new Response(
            JSON.stringify({
              data: GROUPS_FIXTURE,
              meta: {
                archivedGroups: [],
                cycleSlug: "2026-11",
                reminderCooldowns: [],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ data: { notifications: [], hasChanges: false } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

    renderSplitGroups();

    const spotlight = screen.getByTestId("spotlight-partition");
    const editRatioButtons = within(spotlight).getAllByRole("button", {
      name: "Edit Ratios",
    });
    expect(editRatioButtons.length).toBeGreaterThanOrEqual(1);
    await user.click(editRatioButtons[editRatioButtons.length - 1]);

    const dialog = screen.getByRole("dialog", {
      name: "Edit Split Rules & Ratios",
    });

    const alexInput = within(dialog).getByLabelText(
      "Alex Rivera share percentage",
    );
    const elenaInput = within(dialog).getByLabelText(
      "Elena Rostova share percentage",
    );
    const samiraInput = within(dialog).getByLabelText(
      "Samira Patel share percentage",
    );

    // Invalid total (50 + 30 + 10 = 90%) disables Save Ratios and shows 100.00% requirement
    await user.clear(alexInput);
    await user.type(alexInput, "50");
    await user.clear(elenaInput);
    await user.type(elenaInput, "30");
    await user.clear(samiraInput);
    await user.type(samiraInput, "10");

    expect(within(dialog).getByText("90.00% of 100.00%")).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        "Custom split ratios must sum to 100.00% before saving.",
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Save Ratios" }),
    ).toBeDisabled();

    // Valid total (50 + 30 + 20 = 100%)
    await user.clear(samiraInput);
    await user.type(samiraInput, "20");

    expect(within(dialog).getByText("100.00% of 100.00%")).toBeInTheDocument();
    const saveBtn = within(dialog).getByRole("button", { name: "Save Ratios" });
    expect(saveBtn).not.toBeDisabled();
    await user.click(saveBtn);

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/groups/grp-apt-4b",
      expect.objectContaining({ method: "PATCH" }),
    );
    expect(
      within(spotlight).queryByText("Custom split ratios need review"),
    ).not.toBeInTheDocument();

    // Open Audit Log Drawer via "Log" button and verify recorded entries + filtering
    await user.click(
      within(spotlight).getByRole("button", { name: "Audit Log" }),
    );

    const drawer = screen.getByTestId("audit-log-drawer");
    expect(
      screen.getByRole("dialog", { name: "Audit Log · Apt 4B Roommates" }),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByText(
        "Updated split ratios (Custom Ratios) and cleared review flag",
      ),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByText(
        "Samira Patel joined in PERCENTAGE mode (0% initial share; review required)",
      ),
    ).toBeInTheDocument();
    expect(
      within(drawer).getAllByText(
        /Existing expense split records remain unchanged\./i,
      ).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      within(drawer).queryByText(/Expense\.split_breakdown/i),
    ).not.toBeInTheDocument();

    // Filter to Rules (includes ratios & governance events)
    await user.click(within(drawer).getByRole("tab", { name: "Rules" }));
    expect(
      within(drawer).getByText(
        "Updated split ratios (Custom Ratios) and cleared review flag",
      ),
    ).toBeInTheDocument();
    expect(
      within(drawer).getByText(
        "Samira Patel joined in PERCENTAGE mode (0% initial share; review required)",
      ),
    ).toBeInTheDocument();

    // Search filter narrows events by text
    const searchInput = within(drawer).getByPlaceholderText("Filter log...");
    await user.type(searchInput, "joined in PERCENTAGE");
    expect(
      within(drawer).queryByText(
        "Updated split ratios (Custom Ratios) and cleared review flag",
      ),
    ).not.toBeInTheDocument();
    expect(
      within(drawer).getByText(
        "Samira Patel joined in PERCENTAGE mode (0% initial share; review required)",
      ),
    ).toBeInTheDocument();
    await user.clear(searchInput);

    // Filter to Expenses and Settlements tabs
    await user.click(within(drawer).getByRole("tab", { name: "Expenses" }));
    expect(
      within(drawer).getByText("No matching audit events"),
    ).toBeInTheDocument();

    await user.click(within(drawer).getByRole("tab", { name: "Settlements" }));
    expect(
      within(drawer).getByText("No matching audit events"),
    ).toBeInTheDocument();

    await user.click(within(drawer).getByRole("tab", { name: "All Events" }));
    expect(
      screen.getByRole("button", { name: "Export Log" }),
    ).not.toBeDisabled();
  }, 15_000);

  it("opens RecordSettlementModal from WHO OWES WHOM Mark Settled and filters/exports Audit Log events", async () => {
    const user = userEvent.setup();
    const mixedAuditLogs: GroupAuditLogEntry[] = [
      {
        id: "exp-1",
        groupId: "grp-apt-4b",
        category: "LEDGER",
        eventType: "EXPENSE_ADDED",
        actorId: "usr-1",
        actor: {
          id: "usr-1",
          fullName: "Alex Rivera",
          email: "alex@example.com",
          avatarUrl: null,
        },
        summary: 'Alex Rivera added expense "Whole Foods Market"',
        details: ["$368.40 · 3-Way Equal"],
        createdAt: "2026-11-26T14:14:00.000Z",
      },
      {
        id: "settle-1",
        groupId: "grp-apt-4b",
        category: "LEDGER",
        eventType: "SETTLEMENT_RECORDED",
        actorId: "usr-2",
        actor: {
          id: "usr-2",
          fullName: "Elena Rostova",
          email: "elena@example.com",
          avatarUrl: null,
        },
        summary: "Elena Rostova settled $120.00 with Alex Rivera",
        details: ["Payment rail: VENMO"],
        createdAt: "2026-11-24T11:05:00.000Z",
      },
      ...INITIAL_AUDIT_LOGS,
    ];

    const groupsWithMixedLogs: SplitGroupsClientProps["initialData"]["activeGroups"][number][] =
      GROUPS_FIXTURE.map((g, i) =>
        i === 0 ? { ...g, auditLogs: mixedAuditLogs } : g,
      );

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/audit-log")) {
        return new Response(
          JSON.stringify({
            data: mixedAuditLogs,
            meta: {},
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url.startsWith("/api/groups?")) {
        return new Response(
          JSON.stringify({
            data: groupsWithMixedLogs,
            meta: {
              archivedGroups: [],
              cycleSlug: "2026-11",
              reminderCooldowns: [],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ data: { notifications: [], hasChanges: false } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    renderSplitGroups(groupsWithMixedLogs);

    const spotlight = screen.getByTestId("spotlight-partition");
    const markSettledBtn = within(spotlight).getByTestId(
      "who-owes-settle-usr-2-usr-1",
    );
    await user.click(markSettledBtn);

    const settleDialog = screen.getByRole("dialog", {
      name: "Record Settlement",
    });
    expect(
      within(settleDialog).getByDisplayValue("462.50"),
    ).toBeInTheDocument();
    await user.click(
      within(settleDialog).getByRole("button", { name: "Cancel" }),
    );

    await user.click(
      within(spotlight).getByRole("button", { name: "Audit Log" }),
    );
    const auditDrawer = screen.getByTestId("audit-log-drawer");

    await user.click(
      within(auditDrawer).getByRole("tab", { name: "Expenses" }),
    );
    expect(
      within(auditDrawer).getByText(
        'Alex Rivera added expense "Whole Foods Market"',
      ),
    ).toBeInTheDocument();
    expect(
      within(auditDrawer).queryByText(
        "Elena Rostova settled $120.00 with Alex Rivera",
      ),
    ).not.toBeInTheDocument();

    await user.click(
      within(auditDrawer).getByRole("tab", { name: "Settlements" }),
    );
    expect(
      within(auditDrawer).getByText(
        "Elena Rostova settled $120.00 with Alex Rivera",
      ),
    ).toBeInTheDocument();
    expect(
      within(auditDrawer).queryByText(
        'Alex Rivera added expense "Whole Foods Market"',
      ),
    ).not.toBeInTheDocument();
  });

  it("renders empty state instead of error banner when GET /api/audit-logs returns 404", async () => {
    const user = userEvent.setup();
    const groupsWithoutLogs = GROUPS_FIXTURE.map((g, i) =>
      i === 0 ? { ...g, auditLogs: [] } : g,
    );

    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url.startsWith("/api/audit-logs?")) {
        return new Response(
          JSON.stringify({
            error: "Record not found",
            code: "RECORD_NOT_FOUND",
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ data: { notifications: [], hasChanges: false } }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }) as unknown as typeof fetch;

    renderSplitGroups(groupsWithoutLogs);

    const spotlight = screen.getByTestId("spotlight-partition");
    await user.click(
      within(spotlight).getByRole("button", { name: "Audit Log" }),
    );

    const auditDrawer = screen.getByTestId("audit-log-drawer");
    expect(
      await within(auditDrawer).findByText("No matching audit events"),
    ).toBeInTheDocument();
    expect(
      within(auditDrawer).queryByText("Could not load audit history"),
    ).not.toBeInTheDocument();
  });
});
