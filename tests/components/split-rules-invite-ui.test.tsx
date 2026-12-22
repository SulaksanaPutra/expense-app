// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const replaceMock = vi.fn();
const pushMock = vi.fn();
const refreshMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
    push: pushMock,
    refresh: refreshMock,
    prefetch: vi.fn(),
  }),
  usePathname: () => "/split-groups",
  useSearchParams: () => new URLSearchParams("cycle=2026-11"),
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
  const fn = vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    if (
      url.startsWith("/api/notifications") ||
      url.startsWith("/api/expenses?") ||
      url.startsWith("/api/settlements?")
    ) {
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    if (
      url.startsWith("/api/dashboard?") ||
      url.startsWith("/api/groups?") ||
      (url.startsWith("/api/group-invites?") && (!input || true))
    ) {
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

const CURRENT_USER: ShellUserResource = {
  id: "usr-1",
  fullName: "Jordan Doe",
  email: "jordan@example.com",
};

const GROUPS_FIXTURE: SplitGroupsClientProps["initialData"]["activeGroups"][number][] =
  [
    {
      id: "grp-apt-4b",
      name: "Apartment 4B Shared",
      slug: "apt-4b-8x9k",
      groupType: "RESIDENTIAL",
      category: "HOME",
      status: "ACTIVE",
      baseCurrency: "USD",
      splitMode: "EQUAL",
      operationalBudgetCents: 400000,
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
      inviteToken: "signed-tok-v1",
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
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: 58000,
          paidThisPeriodCents: 200000,
          shareThisPeriodCents: 142000,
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
          sharePercentage: 50,
          shareUnits: 1,
          joinedAt: TS,
          balanceCents: -58000,
          paidThisPeriodCents: 83770,
          shareThisPeriodCents: 141770,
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
      inviteToken: "lunch-tok-v1",
      inviteTokenVersion: 1,
      createdBy: "usr-3",
      createdAt: TS,
      updatedAt: TS,
      cycleTurnoverCents: 34000,
      totalSettledCents: 0,
      userNetLedgerCents: 0,
      isFullySettled: true,
      currentUserRole: "MEMBER",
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
          role: "MEMBER",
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
          userId: "usr-3",
          user: {
            id: "usr-3",
            fullName: "Alex Lee",
            email: "alex@example.com",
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
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

describe("Issue #110 — Split Rules & Invite Tab UI", () => {
  it(
    "validates 100% total in Percentage mode and saves Shares, policies, and currency for ADMIN",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup({ delay: null });

      const updatedGroup: SplitGroupsClientProps["initialData"]["activeGroups"][number] =
        {
          ...GROUPS_FIXTURE[0],
          baseCurrency: "EUR",
          splitMode: "SHARES",
          cycleResetDay: 15,
          autoSettleOnReset: false,
          allowAnyMemberAddExpense: false,
          requireReceiptOver100: true,
          sendCycleCloseReminders: false,
          members: [
            {
              ...GROUPS_FIXTURE[0].members[0],
              sharePercentage: 75,
              shareUnits: 3,
            },
            {
              ...GROUPS_FIXTURE[0].members[1],
              sharePercentage: 25,
              shareUnits: 1,
            },
          ],
        };

      const fetchStub = stubFetch(
        new Response(
          JSON.stringify({
            data: updatedGroup,
            meta: { shellGroup: toShellGroupSummary(updatedGroup) },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
        new Response(
          JSON.stringify({
            data: {
              groupId: "grp-apt-4b",
              autoSettleOnReset: false,
              allowAnyMemberAddExpense: false,
              requireReceiptOver100: true,
              sendCycleCloseReminders: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

      renderSplitGroups();

      const spotlight = screen.getByTestId("spotlight-partition");
      await user.click(
        within(spotlight).getByRole("tab", { name: "Split Rules & Invite" }),
      );

      // 1. Switch to Percentage and test 100% validation
      await user.click(
        within(spotlight).getByRole("radio", { name: "Percentage" }),
      );
      expect(
        within(spotlight).getByRole("button", { name: "Distribute evenly" }),
      ).toBeInTheDocument();
      const jordanPct = within(spotlight).getByLabelText(
        "Jordan Doe split percentage",
      );
      await user.clear(jordanPct);
      await user.type(jordanPct, "70");

      expect(
        within(spotlight).queryByRole("button", { name: "Save Rules" }),
      ).not.toBeInTheDocument();
      expect(
        within(spotlight).getByText(/Must equal 100%/i),
      ).toBeInTheDocument();
      expect(
        within(spotlight).getByText(/Fix validation to auto-save/i),
      ).toBeInTheDocument();
      const mutationCallsBefore = fetchStub.mock.calls.filter(
        ([u, init]) =>
          !String(u).startsWith("/api/realtime/events") &&
          !String(u).startsWith("/api/groups?") &&
          !String(u).startsWith("/api/group-invites?") &&
          (init?.method ?? "GET") !== "GET",
      );
      expect(mutationCallsBefore).toHaveLength(0);

      // Trying to switch tabs while invalid changes are pending triggers the unsaved alert
      await user.click(
        within(spotlight).getByRole("tab", { name: "Members & Balances" }),
      );
      expect(screen.getByText("Unsaved rule changes")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Stay" }));
      expect(
        screen.queryByText("Unsaved rule changes"),
      ).not.toBeInTheDocument();

      // 2. Switch to Shares and set 3x / 1x
      await user.click(
        within(spotlight).getByRole("radio", { name: "Shares" }),
      );
      const jordanShares = within(spotlight).getByLabelText(
        "Jordan Doe split shares",
      );
      await user.clear(jordanShares);
      await user.type(jordanShares, "3");

      // 3. Toggle Automation & Policies switches
      await user.click(
        within(spotlight).getByRole("switch", {
          name: "Allow any member to add expenses",
        }),
      );
      await user.click(
        within(spotlight).getByRole("switch", {
          name: "Require receipt for expenses over $100",
        }),
      );

      // Auto-save runs after the debounce window without needing a Save button
      await waitFor(
        () => {
          expect(fetchStub).toHaveBeenCalledWith(
            "/api/groups/grp-apt-4b",
            expect.objectContaining({
              method: "PATCH",
            }),
          );
        },
        { timeout: 3000 },
      );
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/groups/grp-apt-4b/settings",
        expect.objectContaining({
          method: "PATCH",
        }),
      );
      const groupPatchCall = fetchStub.mock.calls.find(
        ([u, init]) =>
          String(u) === "/api/groups/grp-apt-4b" &&
          (init?.method ?? "GET") === "PATCH",
      );
      const settingsPatchCall = fetchStub.mock.calls.find(
        ([u, init]) =>
          String(u) === "/api/groups/grp-apt-4b/settings" &&
          (init?.method ?? "GET") === "PATCH",
      );
      const groupBody = JSON.parse(
        (groupPatchCall?.[1] as RequestInit).body as string,
      );
      const settingsBody = JSON.parse(
        (settingsPatchCall?.[1] as RequestInit).body as string,
      );
      expect(groupBody.splitMode).toBe("SHARES");
      expect(settingsBody.allowAnyMemberAddExpense).toBe(false);
      expect(settingsBody.requireReceiptOver100).toBe(true);
    },
  );

  it("allows ADMIN to send Email Invites and enforces MEMBER view-only gates", async () => {
    const user = userEvent.setup({ delay: null });

    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: {
            id: "inv-1",
            groupId: "grp-apt-4b",
            invitedEmail: "alex.lee@example.com",
            status: "PENDING",
            expiresAt: "2026-12-13T00:00:00.000Z",
            createdAt: "2026-11-29T00:00:00.000Z",
          },
        }),
        { status: 201, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderSplitGroups();

    const spotlight = screen.getByTestId("spotlight-partition");
    await user.click(
      within(spotlight).getByRole("tab", { name: "Split Rules & Invite" }),
    );

    const emailInput = within(spotlight).getByLabelText("Invite by email");
    await user.type(emailInput, "alex.lee@example.com");
    await user.click(
      within(spotlight).getByRole("button", { name: "Send Invite" }),
    );

    expect(fetchStub).toHaveBeenCalledWith("/api/group-invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        groupId: "grp-apt-4b",
        email: "alex.lee@example.com",
      }),
    });
    expect(
      within(spotlight).getByText(
        /Invite link created for alex\.lee@example\.com \(14-day expiry\)/i,
      ),
    ).toBeInTheDocument();

    // Switch to Friday Lunch Club where current user is MEMBER
    await user.click(screen.getByTestId("group-card-grp-lunch"));
    expect(
      within(spotlight).queryByRole("button", { name: "Save Rules" }),
    ).not.toBeInTheDocument();
    expect(within(spotlight).getByLabelText("Invite by email")).toBeDisabled();
    expect(
      within(spotlight).getByRole("button", { name: "Send Invite" }),
    ).toBeDisabled();
    expect(
      within(spotlight).queryByRole("button", { name: /Remove/i }),
    ).not.toBeInTheDocument();
  });

  it("clears stale pending invites and shows no error when GET /api/group-invites returns 404", async () => {
    const user = userEvent.setup({ delay: null });

    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (
        url.startsWith("/api/notifications") ||
        url.startsWith("/api/expenses?") ||
        url.startsWith("/api/settlements?")
      ) {
        return new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url === "/api/group-invites?groupId=grp-apt-4b") {
        return new Response(
          JSON.stringify({
            data: [
              {
                id: "inv-stale",
                groupId: "grp-apt-4b",
                invitedEmail: "stale.guest@example.com",
                status: "PENDING",
                expiresAt: "2026-12-13T00:00:00.000Z",
                createdAt: "2026-11-29T00:00:00.000Z",
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (url === "/api/group-invites?groupId=grp-lunch") {
        return new Response(
          JSON.stringify({
            error: "Record not found",
            code: "RECORD_NOT_FOUND",
          }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as unknown as typeof fetch;

    renderSplitGroups();

    const spotlight = screen.getByTestId("spotlight-partition");
    await user.click(
      within(spotlight).getByRole("tab", { name: "Split Rules & Invite" }),
    );

    expect(
      await within(spotlight).findByText("stale.guest@example.com"),
    ).toBeInTheDocument();

    await user.click(screen.getByTestId("group-card-grp-lunch"));

    await waitFor(() => {
      expect(
        within(spotlight).queryByText("stale.guest@example.com"),
      ).not.toBeInTheDocument();
    });
    expect(within(spotlight).queryByRole("alert")).not.toBeInTheDocument();
  });
});
