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
import {
  renderHookWithQuery as renderHook,
  renderWithQuery as render,
} from "../helpers/query-wrapper";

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
import type { ShellUserResource } from "@/dto/shell";
import {
  SplitGroupsClient,
  type SplitGroupsClientProps,
} from "@/app/(app)/split-groups/components/split-groups-client";
import { useGroupsData } from "@/app/(app)/split-groups/hooks/use-groups-data";

const TS = "2026-11-01T00:00:00.000Z";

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

const originalFetch = globalThis.fetch;

function stubFetch(...responses: Response[]) {
  let idx = 0;
  const fn = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    if (
      url.startsWith("/api/notifications") ||
      url.startsWith("/api/expenses?") ||
      url.startsWith("/api/settlements?") ||
      (method === "GET" && url.startsWith("/api/group-invites"))
    ) {
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (
      url.startsWith("/api/dashboard?") ||
      url.startsWith("/api/groups?") ||
      (url === "/api/groups" && method === "GET")
    ) {
      return new Response(JSON.stringify({ error: "ignored" }), {
        status: 404,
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

const CURRENT_USER: ShellUserResource = {
  id: "usr-1",
  fullName: "Jordan Doe",
  email: "jordan@example.com",
};

const INITIAL_ACTIVE_GROUPS: SplitGroupsClientProps["initialData"]["activeGroups"][number][] =
  [
    {
      id: "grp-apt-4b",
      name: "Apartment 4B Shared",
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
      tripAutoArchiveEnabled: false,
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
      cycleTurnoverCents: 283770,
      totalSettledCents: 0,
      userNetLedgerCents: 58000,
      isFullySettled: false,
      currentUserRole: "ADMIN",
      debts: [],
      members: [
        {
          groupId: "grp-apt-4b",
          userId: "usr-1",
          user: {
            id: "usr-1",
            fullName: "Jordan Doe",
            email: "jordan@example.com",
            avatarUrl: null,
          },
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 33.33,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 58000,
          paidThisPeriodCents: 152590,
          shareThisPeriodCents: 94590,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-2",
          user: {
            id: "usr-2",
            fullName: "Marcus Kim",
            email: "marcus@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 33.33,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: -29000,
          paidThisPeriodCents: 65590,
          shareThisPeriodCents: 94590,
          isCurrentUser: false,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-3",
          user: {
            id: "usr-3",
            fullName: "Alex Lee",
            email: "alex@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 33.34,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: -29000,
          paidThisPeriodCents: 65590,
          shareThisPeriodCents: 94590,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
    },
    {
      id: "grp-cabin",
      name: "Weekend Cabin Crew",
      slug: "weekend-cabin",
      groupType: "TRIP",
      category: "TRIP",
      status: "ACTIVE",
      baseCurrency: "USD",
      splitMode: "CUSTOM",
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
      inviteToken: "token-cabin",
      inviteTokenVersion: 1,
      createdBy: "usr-2",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 124000,
      totalSettledCents: 0,
      userNetLedgerCents: -14540,
      isFullySettled: false,
      currentUserRole: "MEMBER",
      debts: [],
      members: [
        {
          groupId: "grp-cabin",
          userId: "usr-1",
          user: {
            id: "usr-1",
            fullName: "Jordan Doe",
            email: "jordan@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: -14540,
          paidThisPeriodCents: 47460,
          shareThisPeriodCents: 62000,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-cabin",
          userId: "usr-2",
          user: {
            id: "usr-2",
            fullName: "Marcus Kim",
            email: "marcus@example.com",
            avatarUrl: null,
          },
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 14540,
          paidThisPeriodCents: 76540,
          shareThisPeriodCents: 62000,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
    },
    {
      id: "grp-lunch",
      name: "Friday Lunch Club",
      slug: "friday-lunch",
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
      tripAutoArchiveEnabled: false,
      tripAutoArchiveDays: 14,
      residentialLeasePromptEnabled: true,
      zeroBalanceSince: null,
      leasePromptSnoozedUntil: null,
      archivedAt: null,
      archivedBy: null,
      inviteToken: "token-lunch",
      inviteTokenVersion: 1,
      createdBy: "usr-1",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 34000,
      totalSettledCents: 0,
      userNetLedgerCents: 0,
      isFullySettled: true,
      currentUserRole: "ADMIN",
      debts: [],
      members: [
        {
          groupId: "grp-lunch",
          userId: "usr-1",
          user: {
            id: "usr-1",
            fullName: "Jordan Doe",
            email: "jordan@example.com",
            avatarUrl: null,
          },
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 0,
          paidThisPeriodCents: 17000,
          shareThisPeriodCents: 17000,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-lunch",
          userId: "usr-2",
          user: {
            id: "usr-2",
            fullName: "Marcus Kim",
            email: "marcus@example.com",
            avatarUrl: null,
          },
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 0,
          paidThisPeriodCents: 17000,
          shareThisPeriodCents: 17000,
          isCurrentUser: false,
          isGuest: false,
        },
      ],
    },
  ];

function renderSplitGroupsPage(
  dataOverrides?: Partial<SplitGroupsClientProps["initialData"]>,
  shellGroups?: (ReturnType<typeof composeShellState>["groups"][number] & {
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
  })[],
) {
  const pageData: SplitGroupsClientProps["initialData"] = {
    activeGroups: INITIAL_ACTIVE_GROUPS,
    archivedGroups: [],
    cycleSlug: "2026-11",
    reminderCooldowns: [],
    loadError: null,
    ...dataOverrides,
  };

  const groupsForShell =
    shellGroups ?? pageData.activeGroups.map(toShellGroupSummary);

  return render(
    <AppShell groups={groupsForShell} user={CURRENT_USER}>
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
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

describe("Split Groups v2 Active View, 4-Column Cards, Create/Edit Modal & Card Menu", () => {
  it("renders 4-column desktop grid with category badge, split rule, AvatarStack, Cycle Spend, and Your Net", () => {
    renderSplitGroupsPage();

    const grid = screen.getByRole("region", { name: "Active split groups" });
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("xl:grid-cols-4");

    const aptCard = screen.getByTestId("group-card-grp-apt-4b");
    expect(within(aptCard).getByText("Home")).toBeInTheDocument();
    expect(
      within(aptCard).getByText("Apartment 4B Shared"),
    ).toBeInTheDocument();
    expect(
      within(aptCard).getByText("3-Way Equal (33.3%)"),
    ).toBeInTheDocument();
    expect(
      within(aptCard).getByRole("group", {
        name: /Members: Jordan Doe, Marcus Kim, Alex Lee/i,
      }),
    ).toBeInTheDocument();
    expect(within(aptCard).getByText("Cycle Spend")).toBeInTheDocument();
    expect(within(aptCard).getByText("$2,837.70")).toBeInTheDocument();
    expect(within(aptCard).getByText("Your Net")).toBeInTheDocument();
    expect(within(aptCard).getByText("+$580.00")).toBeInTheDocument();

    const cabinCard = screen.getByTestId("group-card-grp-cabin");
    expect(within(cabinCard).getByText("Trip")).toBeInTheDocument();
    expect(within(cabinCard).getByText("Itemized Custom")).toBeInTheDocument();
    expect(within(cabinCard).getByText("-$145.40")).toBeInTheDocument();

    const lunchCard = screen.getByTestId("group-card-grp-lunch");
    expect(within(lunchCard).getByText("Dining")).toBeInTheDocument();
    expect(within(lunchCard).getByText("2-Way (50/50)")).toBeInTheDocument();
    expect(within(lunchCard).getByText("Settled")).toBeInTheDocument();

    const spotlight = screen.getByTestId("spotlight-partition");
    expect(within(spotlight).getByText("Owed to you")).toBeInTheDocument();
    expect(
      within(spotlight).queryByText("Owed by group"),
    ).not.toBeInTheDocument();
  });

  it("formats huge >= $1M Cycle Spend and Your Net in compact notation with full title and shows Owed by group for other positive members", async () => {
    const user = userEvent.setup({ delay: null });
    const hugeGroup: SplitGroupsClientProps["initialData"]["activeGroups"][number] =
      {
        ...INITIAL_ACTIVE_GROUPS[0],
        id: "grp-huge",
        name: "Mega Venture",
        cycleTurnoverCents: 11_239_000_000,
        userNetLedgerCents: -4_560_000_000,
        members: [
          {
            ...INITIAL_ACTIVE_GROUPS[0].members[0],
            balanceCents: -4_560_000_000,
          },
          {
            ...INITIAL_ACTIVE_GROUPS[0].members[1],
            user: {
              ...INITIAL_ACTIVE_GROUPS[0].members[1].user,
              fullName: "Maximilian",
            },
            balanceCents: 6_600_000_000,
            isCurrentUser: false,
          },
        ],
      };

    renderSplitGroupsPage({ activeGroups: [hugeGroup] });

    const hugeCard = screen.getByTestId("group-card-grp-huge");
    const spendEl = within(hugeCard).getByText("$112.4M");
    expect(spendEl).toHaveAttribute("title", "$112,390,000.00");
    const netEl = within(hugeCard).getByText("-$45.6M");
    expect(netEl).toHaveAttribute("title", "-$45,600,000.00");

    const spotlight = screen.getByTestId("spotlight-partition");
    expect(within(spotlight).getByText("Owed by group")).toBeInTheDocument();
    expect(
      within(spotlight).queryByText("Owed to you"),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create Group" }));
    const createDialog = screen.getByRole("dialog", { name: "Create Group" });
    expect(
      within(createDialog).getByRole("radio", { name: "Shares" }),
    ).toBeInTheDocument();
    await user.click(
      within(createDialog).getByRole("button", { name: /Currency/i }),
    );
    expect(
      within(createDialog).getByRole("option", { name: "USD — US Dollar ($)" }),
    ).toBeInTheDocument();
  });

  it("selects a group into Spotlight and syncs Sidebar ACTIVE GROUP when clicking a group card", async () => {
    const user = userEvent.setup({ delay: null });
    renderSplitGroupsPage();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    const splitGroupsLink = within(nav).getByRole("link", {
      name: /Split Groups/i,
    });
    expect(within(splitGroupsLink).getByText("3")).toBeInTheDocument();

    // Click Weekend Cabin Crew card directly
    await user.click(screen.getByTestId("group-card-grp-cabin"));

    expect(replaceMock).toHaveBeenCalledWith(
      "/split-groups?cycle=2026-11&group=grp-cabin",
      { scroll: false },
    );

    // Sidebar Active Group switcher reflects Weekend Cabin Crew
    expect(
      screen.getByRole("button", { name: /Active Group/i }),
    ).toHaveTextContent("Weekend Cabin Crew");

    // Spotlight panel switches to Weekend Cabin Crew
    const spotlight = screen.getByTestId("spotlight-partition");
    expect(
      within(spotlight).getByRole("heading", { name: "Weekend Cabin Crew" }),
    ).toBeInTheDocument();
  });

  it("opens the card ⋮ menu with Edit Group, Split Rules & Invite, Audit Log, and Archive Group", async () => {
    const user = userEvent.setup({ delay: null });
    renderSplitGroupsPage();

    await user.click(
      screen.getByRole("button", { name: "Actions for Apartment 4B Shared" }),
    );

    expect(
      screen.getByRole("menuitem", { name: "Edit Group" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Split Rules & Invite" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Audit Log" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Archive Group" }),
    ).toBeInTheDocument();

    // Click Split Rules & Invite from card menu
    await user.click(
      screen.getByRole("menuitem", { name: "Split Rules & Invite" }),
    );
    expect(screen.getByTestId("member-invitation-gateway")).toBeInTheDocument();
  });

  it("creates a new group and edits an existing group via Create / Edit Group modal with v2 categories", async () => {
    const user = userEvent.setup({ delay: null });
    const createdGroup: SplitGroupsClientProps["initialData"]["activeGroups"][number] =
      {
        id: "grp-utilities",
        name: "Shared Utilities",
        slug: "shared-utilities-abc123",
        groupType: "RECURRING",
        category: "UTILITIES",
        status: "ACTIVE",
        baseCurrency: "EUR",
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
        inviteToken: "tok-util",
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
            groupId: "grp-utilities",
            userId: "usr-1",
            user: {
              id: "usr-1",
              fullName: "Jordan Doe",
              email: "jordan@example.com",
              avatarUrl: null,
            },
            role: "ADMIN",
            status: "ACTIVE",
            sharePercentage: 100,
            shareUnits: 1,
            joinedAt: TS,
            balanceCents: 0,
            paidThisPeriodCents: 0,
            shareThisPeriodCents: 0,
            isCurrentUser: true,
            isGuest: false,
          },
        ],
      };

    const updatedGroup: SplitGroupsClientProps["initialData"]["activeGroups"][number] =
      {
        ...createdGroup,
        name: "Utilities & Fiber",
        category: "OTHER",
        splitMode: "CUSTOM",
      };

    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: createdGroup,
          meta: { shellGroup: toShellGroupSummary(createdGroup) },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
      new Response(
        JSON.stringify({
          data: {
            id: "inv-new",
            groupId: "grp-utilities",
            invitedEmail: "alex@example.com",
            status: "PENDING",
            expiresAt: "2026-12-15T00:00:00.000Z",
            createdAt: TS,
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
      new Response(
        JSON.stringify({
          data: updatedGroup,
          meta: {
            shellGroup: toShellGroupSummary(updatedGroup),
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
      new Response(
        JSON.stringify({
          data: {
            autoSettleOnReset: true,
            allowAnyMemberAddExpense: true,
            requireReceiptOver100: false,
            sendCycleCloseReminders: true,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderSplitGroupsPage();

    // 1. Open Create Group modal
    await user.click(screen.getByRole("button", { name: "Create Group" }));
    const createDialog = screen.getByRole("dialog", { name: "Create Group" });

    // Submit empty form to check validation
    await user.click(
      within(createDialog).getByRole("button", { name: "Create Group" }),
    );
    expect(
      within(createDialog).getByText("Please enter a group name."),
    ).toBeInTheDocument();
    const mutationCallsBefore = fetchStub.mock.calls.filter(
      ([u, init]) =>
        !String(u).startsWith("/api/notifications") &&
        !String(u).startsWith("/api/expenses?") &&
        !String(u).startsWith("/api/settlements?") &&
        !String(u).startsWith("/api/groups?") &&
        (init?.method ?? "GET") !== "GET",
    );
    expect(mutationCallsBefore).toHaveLength(0);

    // Fill fields: Name, Category=Utilities, Default Split Method=Percent, Currency=EUR, Member email
    await user.type(
      within(createDialog).getByLabelText(/Group Name/i),
      "Shared Utilities",
    );
    await user.click(
      within(createDialog).getByRole("radio", { name: "Utilities" }),
    );
    await user.click(
      within(createDialog).getByRole("radio", { name: "Percent" }),
    );
    await user.click(
      within(createDialog).getByRole("button", { name: /Currency/i }),
    );
    await user.click(
      within(createDialog).getByRole("option", { name: /EUR/i }),
    );

    await user.type(
      within(createDialog).getByLabelText("Add member by email"),
      "alex@example.com",
    );
    await user.click(within(createDialog).getByRole("button", { name: "Add" }));
    expect(
      within(createDialog).getByText("alex@example.com"),
    ).toBeInTheDocument();

    await user.click(
      within(createDialog).getByRole("button", { name: "Create Group" }),
    );

    const postCalls = fetchStub.mock.calls.filter(
      ([u, init]) =>
        String(u) === "/api/groups" && (init?.method ?? "GET") === "POST",
    );
    expect(postCalls).toHaveLength(1);
    expect(JSON.parse(String(postCalls[0][1]?.body))).toEqual({
      name: "Shared Utilities",
      category: "UTILITIES",
      splitMode: "PERCENTAGE",
      baseCurrency: "EUR",
      operationalBudgetCents: null,
      billingCycleAnchorDay: 1,
      memberEmails: ["alex@example.com"],
    });

    const newCard = screen.getByTestId("group-card-grp-utilities");
    expect(within(newCard).getByText("Shared Utilities")).toBeInTheDocument();
    expect(within(newCard).getByText("Utilities")).toBeInTheDocument();

    // 2. Edit the newly created group inline via card ⋮ menu -> Edit Group (opens Split Rules & Invite)
    await user.click(
      screen.getByRole("button", { name: "Actions for Shared Utilities" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit Group" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    const spotlight = screen.getByTestId("spotlight-partition");
    const editNameInput = within(spotlight).getByLabelText(/Group Name/i);
    await user.clear(editNameInput);
    await user.type(editNameInput, "Utilities & Fiber");
    await user.click(within(spotlight).getByRole("radio", { name: "Other" }));

    expect(
      within(spotlight).queryByRole("button", { name: "Save Rules" }),
    ).not.toBeInTheDocument();

    await waitFor(
      () => {
        const calls = fetchStub.mock.calls.filter(
          ([u, init]) =>
            !String(u).startsWith("/api/realtime/events") &&
            !String(u).startsWith("/api/groups?") &&
            (init?.method ?? "GET") !== "GET",
        );
        expect(calls).toHaveLength(4);
      },
      { timeout: 3000 },
    );

    const allMutationCalls = fetchStub.mock.calls.filter(
      ([u, init]) =>
        !String(u).startsWith("/api/realtime/events") &&
        !String(u).startsWith("/api/groups?") &&
        (init?.method ?? "GET") !== "GET",
    );
    expect(allMutationCalls).toHaveLength(4);
    expect(allMutationCalls[2][0]).toBe("/api/groups/grp-utilities");
    expect(allMutationCalls[2][1]?.method).toBe("PATCH");
    expect(JSON.parse(String(allMutationCalls[2][1]?.body))).toMatchObject({
      name: "Utilities & Fiber",
      category: "OTHER",
    });
    expect(allMutationCalls[3][0]).toBe("/api/groups/grp-utilities/settings");
    expect(allMutationCalls[3][1]?.method).toBe("PATCH");
    await waitFor(() => {
      expect(within(newCard).getByText("Utilities & Fiber")).toBeInTheDocument();
      expect(within(newCard).getByText("Other")).toBeInTheDocument();
    });
  }, 15_000);

  it("renders empty state and error state with retry action", async () => {
    const user = userEvent.setup({ delay: null });

    renderSplitGroupsPage({ activeGroups: [], loadError: null }, []);
    expect(screen.getByText("No active split groups yet")).toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Create Group" }).length,
    ).toBeGreaterThanOrEqual(1);

    cleanup();

    renderSplitGroupsPage(
      { activeGroups: [], loadError: "Database connection timed out." },
      [],
    );
    expect(screen.getByText("Could not load split groups")).toBeInTheDocument();
    expect(
      screen.getByText("Database connection timed out."),
    ).toBeInTheDocument();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        async () =>
          new Response(JSON.stringify({ data: [] }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );

    await user.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        "/api/groups",
        expect.anything(),
      );
    });
    expect(refreshMock).not.toHaveBeenCalled();
  });

  it("reloads groups cleanly in useGroupsData when reminders, debts, cycle summaries, and settings return 404", async () => {
    const notFound = () =>
      new Response(
        JSON.stringify({
          error: "Record not found",
          code: "RECORD_NOT_FOUND",
        }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );

    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "/api/groups") {
        return new Response(
          JSON.stringify({ data: [INITIAL_ACTIVE_GROUPS[0]] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/reminders") {
        return notFound();
      }
      if (url === "/api/group-members?groupId=grp-apt-4b") {
        return new Response(
          JSON.stringify({ data: INITIAL_ACTIVE_GROUPS[0].members }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/groups/grp-apt-4b/balances") {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (
        url === "/api/group-balances/active" ||
        url === "/api/group-debts" ||
        url === "/api/group-cycle-summaries?cycleSlug=2026-10" ||
        url === "/api/groups/grp-apt-4b/debts" ||
        url === "/api/groups/grp-apt-4b/cycle-summaries?cycleSlug=2026-10" ||
        url === "/api/groups/grp-apt-4b/settings"
      ) {
        return notFound();
      }
      throw new Error(`Unexpected fetch URL in useGroupsData test: ${url}`);
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useGroupsData({
        cycle: "2026-10",
        initialCycleSlug: "2026-11",
        currentUserId: "usr-1",
      }),
    );

    await waitFor(() => {
      expect(result.current.serverData).not.toBeNull();
    });

    expect(result.current.refreshError).toBeNull();
    expect(result.current.serverData?.cycleSlug).toBe("2026-10");
    expect(result.current.serverData?.activeGroups).toHaveLength(1);
    expect(result.current.serverData?.activeGroups[0]?.debts).toEqual([]);
    expect(result.current.serverData?.reminderCooldowns).toEqual([]);
  });
});
