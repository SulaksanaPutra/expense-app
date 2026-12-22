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
import { JoinGroupClient } from "@/app/join/[slug]/components/join-group-client";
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
    fullName: "Samira Patel",
    email: "samira@example.com",
    avatarUrl: null,
  },
  "usr-4": {
    id: "usr-4",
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
      debts: [],
      members: [
        {
          groupId: "grp-apt-4b",
          userId: "usr-1",
          user: USERS["usr-1"],
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 60,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 238375,
          shareThisPeriodCents: 192125,
          balanceCents: 46250,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-2",
          user: USERS["usr-2"],
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 40,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 145875,
          shareThisPeriodCents: 192125,
          balanceCents: -46250,
          isCurrentUser: false,
          isGuest: false,
        },
        {
          groupId: "grp-apt-4b",
          userId: "usr-3",
          user: USERS["usr-3"],
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 0,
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
    {
      id: "grp-tahoe",
      name: "Tahoe Ski Cabin",
      slug: "tahoe-ski",
      groupType: "TRIP",
      category: "TRIP",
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
      members: [
        {
          groupId: "grp-tahoe",
          userId: "usr-1",
          user: USERS["usr-1"],
          role: "MEMBER",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 60000,
          shareThisPeriodCents: 60000,
          balanceCents: 0,
          isCurrentUser: true,
          isGuest: false,
        },
        {
          groupId: "grp-tahoe",
          userId: "usr-4",
          user: USERS["usr-4"],
          role: "ADMIN",
          status: "ACTIVE",
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          paidThisPeriodCents: 60000,
          shareThisPeriodCents: 60000,
          balanceCents: 0,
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
});

describe("Member Invitation Gateway & NEEDS_RATIO_UPDATE UI", () => {
  it("supports Copy link for all members, ADMIN-only Regenerate Link, and hides Regenerate Link for non-admins", async () => {
    const user = userEvent.setup();
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: writeTextMock },
      configurable: true,
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url === "/api/group-invites/regenerate") {
          return new Response(
            JSON.stringify({
              data: {
                groupId: "grp-apt-4b",
                slug: "apt-4b",
                inviteToken: "signed-token-v2",
                inviteTokenVersion: 2,
                invitePath: "/join/apt-4b?token=signed-token-v2",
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

    await user.click(screen.getByRole("tab", { name: "Split Rules & Invite" }));
    const gateway = screen.getByTestId("member-invitation-gateway");
    const linkInput = within(gateway).getByLabelText("Group invite link");
    expect(linkInput).toHaveValue(
      "http://localhost:3000/join/apt-4b?token=signed-token-v1",
    );

    const copyButton = within(gateway).getByRole("button", {
      name: "Copy invite link",
    });
    expect(copyButton).toHaveTextContent("Copy Link");
    await user.click(copyButton);
    expect(writeTextMock).toHaveBeenCalledWith(
      "http://localhost:3000/join/apt-4b?token=signed-token-v1",
    );
    const copiedButton = within(gateway).getByRole("button", {
      name: "Copy invite link",
    });
    expect(copiedButton).toHaveTextContent("Copied");
    expect(copiedButton).not.toBeDisabled();

    expect(fetchSpy).not.toHaveBeenCalledWith(
      "/api/group-invites/regenerate",
      expect.anything(),
    );

    await user.click(screen.getByTestId("group-card-grp-tahoe"));
    const tahoeGateway = screen.getByTestId("member-invitation-gateway");
    expect(
      within(tahoeGateway).queryByRole("button", { name: "Regenerate Link" }),
    ).not.toBeInTheDocument();
    expect(
      within(tahoeGateway).getByText(/Member view · Copy only/i),
    ).toBeInTheDocument();
    const tahoeCopyButton = within(tahoeGateway).getByRole("button", {
      name: "Copy invite link",
    });
    expect(tahoeCopyButton).toBeInTheDocument();
    expect(tahoeCopyButton).toHaveTextContent("Copy Link");
  });

  it("displays NEEDS_RATIO_UPDATE warning AlertBanner and allows ADMIN to save valid 100% custom ratios", async () => {
    const user = userEvent.setup();

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = String(input);
        if (url === "/api/group-members/shares") {
          return new Response(
            JSON.stringify({
              data: [
                { userId: "usr-1", sharePercentage: 50, shareUnits: 50 },
                { userId: "usr-2", sharePercentage: 30, shareUnits: 30 },
                { userId: "usr-3", sharePercentage: 20, shareUnits: 20 },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/groups/grp-apt-4b") {
          return new Response(
            JSON.stringify({
              data: {
                id: "grp-apt-4b",
                status: "ACTIVE",
                splitMode: "PERCENTAGE",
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
    expect(
      within(spotlight).getByText("Custom split ratios need review"),
    ).toBeInTheDocument();

    const bannerEditButton = within(
      within(spotlight).getByRole("alert"),
    ).getByRole("button", { name: "Edit Ratios" });
    await user.click(bannerEditButton);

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

    await user.clear(alexInput);
    await user.type(alexInput, "50");
    await user.clear(elenaInput);
    await user.type(elenaInput, "30");
    await user.clear(samiraInput);
    await user.type(samiraInput, "20");

    const saveButton = within(dialog).getByRole("button", {
      name: "Save Ratios",
    });
    expect(saveButton).not.toBeDisabled();
    await user.click(saveButton);

    expect(fetchSpy).toHaveBeenCalledWith("/api/group-members/shares", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-apt-4b",
        splitMode: "PERCENTAGE",
        memberShares: [
          { userId: "usr-1", sharePercentage: 50 },
          { userId: "usr-2", sharePercentage: 30 },
          { userId: "usr-3", sharePercentage: 20 },
        ],
      }),
    });
    expect(fetchSpy).toHaveBeenCalledWith("/api/groups/grp-apt-4b", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        splitMode: "PERCENTAGE",
        status: "ACTIVE",
      }),
    });

    expect(
      within(spotlight).queryByText("Custom split ratios need review"),
    ).not.toBeInTheDocument();
  });
});

describe("JoinGroupClient (/join/[slug]?token=...)", () => {
  it("renders a clean rejection state without duplicate alert title and prioritizes Sign In when unauthenticated", () => {
    const { rerender } = render(
      <JoinGroupClient
        state={{
          status: "invalid",
          code: "REVOKED",
          message:
            "This invite link has been revoked by a group admin. Ask for the latest link.",
          slug: "apt-4b",
          isAuthenticated: false,
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Invitation link revoked" }),
    ).toBeInTheDocument();
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(
      "This invite link has been revoked by a group admin.",
    );
    expect(
      within(alert).queryByText("Invitation link revoked"),
    ).not.toBeInTheDocument();

    const signInLink = screen.getByRole("link", { name: "Sign In" });
    expect(signInLink).toHaveAttribute("href", "/login");
    expect(signInLink.className).toContain("bg-primary");

    const splitGroupsLink = screen.getByRole("link", {
      name: "Go to Split Groups",
    });
    expect(splitGroupsLink).toHaveAttribute("href", "/split-groups");
    expect(splitGroupsLink.className).not.toContain("bg-primary");

    rerender(
      <JoinGroupClient
        state={{
          status: "invalid",
          code: "EXPIRED",
          message: "This invite link has expired.",
          slug: "apt-4b",
          isAuthenticated: true,
        }}
      />,
    );

    expect(
      screen.queryByRole("link", { name: "Sign In" }),
    ).not.toBeInTheDocument();
    const authedBackLink = screen.getByRole("link", {
      name: "Go to Split Groups",
    });
    expect(authedBackLink.className).toContain("bg-primary");
  });

  it("prompts unauthenticated user to sign in while preserving /join/[slug]?token=... redirect", () => {
    render(
      <JoinGroupClient
        state={{
          status: "valid",
          token: "signed-token-v1",
          isAuthenticated: false,
          userEmail: null,
          invite: {
            groupId: "grp-1",
            name: "Apt 4B Roommates",
            slug: "apt-4b",
            groupType: "RESIDENTIAL",
            status: "ACTIVE",
            baseCurrency: "USD",
            splitMode: "EQUAL",
            activeMemberCount: 4,
            alreadyMember: false,
            projectedSharePercentage: 20,
          },
        }}
      />,
    );

    expect(
      screen.getByRole("heading", { name: "Join Apt 4B Roommates" }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Equal Split \(EQUAL\)/i)).toBeInTheDocument();
    expect(screen.getByText(/20% across 5 members/i)).toBeInTheDocument();

    const signInLink = screen.getByRole("link", {
      name: /Sign in to Join Apt 4B Roommates/i,
    });
    expect(signInLink).toHaveAttribute(
      "href",
      "/login?next=%2Fjoin%2Fapt-4b%3Ftoken%3Dsigned-token-v1",
    );
  });

  it("allows authenticated user to accept invite and redirects to /split-groups?group=...", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            groupId: "grp-custom",
            slug: "apt-4b",
            status: "NEEDS_RATIO_UPDATE",
            joinedSharePercentage: 0,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    render(
      <JoinGroupClient
        state={{
          status: "valid",
          token: "signed-token-v1",
          isAuthenticated: true,
          userEmail: "samira@example.com",
          invite: {
            groupId: "grp-custom",
            name: "Apt 4B Custom",
            slug: "apt-4b",
            groupType: "RESIDENTIAL",
            status: "ACTIVE",
            baseCurrency: "USD",
            splitMode: "PERCENTAGE",
            activeMemberCount: 4,
            alreadyMember: false,
            projectedSharePercentage: 0,
          },
        }}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Join Apt 4B Custom" }),
    );

    expect(fetchSpy).toHaveBeenCalledWith("/api/group-invites/accept", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slug: "apt-4b", token: "signed-token-v1" }),
    });
    expect(pushMock).toHaveBeenCalledWith("/split-groups?group=grp-custom");
    expect(refreshMock).toHaveBeenCalledTimes(1);
  });

  it("handles already-a-member state cleanly", () => {
    render(
      <JoinGroupClient
        state={{
          status: "valid",
          token: "signed-token-v1",
          isAuthenticated: true,
          userEmail: "alex@example.com",
          invite: {
            groupId: "grp-apt-4b",
            name: "Apt 4B Roommates",
            slug: "apt-4b",
            groupType: "RESIDENTIAL",
            status: "ACTIVE",
            baseCurrency: "USD",
            splitMode: "EQUAL",
            activeMemberCount: 4,
            alreadyMember: true,
            projectedSharePercentage: 25,
          },
        }}
      />,
    );

    expect(screen.getByText("Already a member")).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open Split Group/i }),
    ).toHaveAttribute("href", "/split-groups?group=grp-apt-4b");
  });
});
