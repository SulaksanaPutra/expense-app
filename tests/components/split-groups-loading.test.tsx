// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import {
  renderHookWithQuery as renderHook,
  renderWithQuery as render,
} from "../helpers/query-wrapper";

const replaceMock = vi.fn();
const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockPathname = "/split-groups";
let mockSearchParams = new URLSearchParams("cycle=2026-10");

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
import { SplitGroupArchivedView } from "@/app/(app)/split-groups/components/split-group-archived-view";
import { useGroupsData } from "@/app/(app)/split-groups/hooks/use-groups-data";

const TS = "2026-11-01T00:00:00.000Z";

const CURRENT_USER: ShellUserResource = {
  id: "usr-1",
  fullName: "Jordan Doe",
  email: "jordan@example.com",
};

const SAMPLE_GROUP: SplitGroupsClientProps["initialData"]["activeGroups"][number] =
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
        sharePercentage: 100,
        shareUnits: 1,
        joinedAt: TS,
        balanceCents: 58000,
        paidThisPeriodCents: 152590,
        shareThisPeriodCents: 94590,
        isCurrentUser: true,
        isGuest: false,
      },
    ],
  };

const SHELL_GROUPS: ReturnType<typeof composeShellState>["groups"] = [
  {
    id: SAMPLE_GROUP.id,
    name: SAMPLE_GROUP.name,
    slug: SAMPLE_GROUP.slug,
    groupType: SAMPLE_GROUP.groupType,
    category: SAMPLE_GROUP.category,
    status: SAMPLE_GROUP.status,
    baseCurrency: SAMPLE_GROUP.baseCurrency,
    splitMode: SAMPLE_GROUP.splitMode,
    currentUserRole: SAMPLE_GROUP.currentUserRole,
    activeSplitCount: 1,
  },
];

const originalFetch = globalThis.fetch;

beforeEach(() => {
  mockPathname = "/split-groups";
  mockSearchParams = new URLSearchParams("cycle=2026-10");
  replaceMock.mockReset();
  pushMock.mockReset();
  refreshMock.mockReset();
});

afterEach(() => {
  cleanup();
  globalThis.fetch = originalFetch;
});

describe("Split Groups loading state", () => {
  it("shows aria-busy and skeleton while fetching on cycle change and clears once resolved", async () => {
    let resolveGroups!: (value: Response) => void;
    const deferredGroups = new Promise<Response>((resolve) => {
      resolveGroups = resolve;
    });

    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "/api/groups") {
        return deferredGroups;
      }
      if (
        url.startsWith("/api/reminders") ||
        url.startsWith("/api/group-balances/active") ||
        url.startsWith("/api/group-debts") ||
        url.startsWith("/api/group-cycle-summaries") ||
        url.startsWith("/api/group-members") ||
        url.startsWith("/api/notifications") ||
        url.startsWith("/api/expenses?") ||
        url.startsWith("/api/settlements?")
      ) {
        return emptyCollectionResponse();
      }
      if (url.includes("/settings")) {
        return new Response(JSON.stringify({ data: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return emptyCollectionResponse();
    }) as unknown as typeof fetch;

    const initialData: SplitGroupsClientProps["initialData"] = {
      activeGroups: [SAMPLE_GROUP],
      archivedGroups: [],
      cycleSlug: "2026-11",
      reminderCooldowns: [],
      loadError: null,
    };

    render(
      <AppShell groups={SHELL_GROUPS} user={CURRENT_USER}>
        <SplitGroupsClient initialData={initialData} defaultCurrency="USD" />
      </AppShell>,
    );

    const page = screen.getByTestId("split-groups-page");
    expect(page).toHaveAttribute("aria-busy", "true");
    expect(screen.getByTestId("split-groups-skeleton")).toBeInTheDocument();
    expect(
      screen.queryByTestId("spotlight-partition"),
    ).not.toBeInTheDocument();

    resolveGroups(
      new Response(JSON.stringify({ data: [SAMPLE_GROUP] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await waitFor(() => {
      expect(page).toHaveAttribute("aria-busy", "false");
    });

    expect(
      screen.queryByTestId("split-groups-skeleton"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("spotlight-partition")).toBeInTheDocument();
  });

  it("exposes isLoading and isFetching from useGroupsData while a cycle query is pending", async () => {
    let resolveGroups!: (value: Response) => void;
    const deferredGroups = new Promise<Response>((resolve) => {
      resolveGroups = resolve;
    });

    globalThis.fetch = vi.fn<typeof fetch>(async (input) => {
      const url = String(input);
      if (url === "/api/groups") {
        return deferredGroups;
      }
      return emptyCollectionResponse();
    }) as unknown as typeof fetch;

    const { result } = renderHook(() =>
      useGroupsData({
        cycle: "2026-10",
        initialCycleSlug: "2026-11",
        currentUserId: "usr-1",
      }),
    );

    expect(result.current.isLoading).toBe(true);
    expect(result.current.isFetching).toBe(true);

    resolveGroups(
      new Response(JSON.stringify({ data: [SAMPLE_GROUP] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await waitFor(() => {
      expect(result.current.isLoading).toBe(false);
    });

    expect(result.current.isFetching).toBe(false);
    expect(result.current.serverData?.cycleSlug).toBe("2026-10");
  });

  it("renders TableLoading in SplitGroupArchivedView when isLoading is true", () => {
    render(
      <SplitGroupArchivedView
        isLoading
        archivedGroups={[]}
        restoringGroupId={null}
        onViewFinalLedger={vi.fn()}
        onOpenAuditLog={vi.fn()}
        onRestoreGroup={vi.fn()}
        onDeleteGroup={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Loading archived groups..."),
    ).toBeInTheDocument();
    expect(screen.queryByText("No archived groups")).not.toBeInTheDocument();
  });
});
