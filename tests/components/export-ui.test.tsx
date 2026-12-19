// @vitest-environment jsdom
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const replaceMock = vi.fn();
const pushMock = vi.fn();
const refreshMock = vi.fn();
let mockPathname = "/dashboard";
let mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-10");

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

import { DashboardClient } from "@/app/(app)/dashboard/components/dashboard-client";
import { ExpensesClient } from "@/app/(app)/expenses/components/expenses-client";
import {
  SettingsClient,
  type SettingsClientProps,
} from "@/app/(app)/settings/components/settings-client";
import { AppShell } from "@/components/shell/app-shell";
import type { DashboardClientProps } from "@/app/(app)/dashboard/components/dashboard-client";
import type { ExpensesClientProps } from "@/app/(app)/expenses/components/expenses-client";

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
    members: [{ id: "u-alex", fullName: "Alex Rivera" }],
  },
];

const DASHBOARD_GROUPS: NonNullable<
  DashboardClientProps["initialGroups"]
>[number][] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 300_000,
    billingCycleAnchorDay: 1,
    cycleResetDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      {
        userId: "u-alex",
        fullName: "Alex Rivera",
        status: "ACTIVE",
      },
    ],
  },
];

const EXPENSE_GROUPS: ExpensesClientProps["initialGroups"][number][] = [
  {
    id: "grp-apt4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b",
    status: "ACTIVE",
    baseCurrency: "USD",
    splitMode: "EQUAL",
    operationalBudgetCents: 300_000,
    billingCycleAnchorDay: 1,
    currentUserRole: "ADMIN",
    currentUserStatus: "ACTIVE",
    members: [
      {
        userId: "u-alex",
        fullName: "Alex Rivera",
        status: "ACTIVE",
      },
    ],
  },
];

const SAMPLE_EXPENSE_REPORT_ROW = {
  expenseId: "exp-1",
  groupId: "grp-apt4b",
  groupName: "Apt 4B Roommates",
  cycleSlug: "2026-11",
  expenseDate: "2026-11-10",
  description: "Groceries",
  category: "GROCERIES",
  paidBy: "u-alex",
  payer: {
    id: "u-alex",
    fullName: "Alex Rivera",
    email: "alex@example.com",
    avatarUrl: null,
  },
  amountCents: 8450,
  currency: "USD",
  splitMethod: "EQUAL",
  isLocked: false,
  syncedAt: "2026-11-10T12:00:00.000Z",
};

const SETTINGS_PROFILE: SettingsClientProps["profileSummary"] = {
  id: "u-alex",
  fullName: "Alex Rivera",
  email: "alex@example.com",
  avatarUrl: null,
  displayCurrency: "USD",
  personalShareCapCents: null,
};

const SETTINGS_PROPS: SettingsClientProps = {
  profileSummary: SETTINGS_PROFILE,
  initialUserSettings: {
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
    updatedAt: "2024-01-15T10:00:00.000Z",
  },
  initialSettlementHandles: [],
  accountStatus: {
    canDelete: true,
    balances: [],
    unsettledGroups: [],
  },
  initialSecurity: {
    sso: {
      googleConnected: false,
      email: "alex@example.com",
      providerLabel: "Google",
      statusLabel: "Not connected",
      twoFactorEnforced: false,
    },
    sessions: [],
    passkeys: [],
  },
  groupCount: 1,
};

describe("Issue #89 — Export UI Triggers across Dashboard, Expenses, and Settings", () => {
  let clickedLinks: Array<{ href: string; download: string }> = [];
  const originalFetch = globalThis.fetch;
  const originalAnchorClick = HTMLAnchorElement.prototype.click;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    clickedLinks = [];
    mockPathname = "/dashboard";
    mockSearchParams = new URLSearchParams("group=grp-apt4b&cycle=2026-10");
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clickedLinks.push({
        href: this.getAttribute("href") ?? "",
        download: this.getAttribute("download") ?? "",
      });
    };
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    HTMLAnchorElement.prototype.click = originalAnchorClick;
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("triggers scoped /api/expenses/report client CSV download from Dashboard", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn<typeof fetch>(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/expenses/report")) {
        return new Response(
          JSON.stringify({
            data: [
              {
                ...SAMPLE_EXPENSE_REPORT_ROW,
                cycleSlug: "2026-10",
                expenseDate: "2026-10-10",
              },
            ],
            meta: {
              truncated: false,
              totalCount: 1,
              limit: 1000,
              lastSyncedAt: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    URL.createObjectURL = vi
      .fn()
      .mockReturnValue("blob:https://ledgersplit.local/dash-csv");
    URL.revokeObjectURL = vi.fn();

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
          initialExpenses={[]}
          currentUserId="u-alex"
          userBaseCurrency="USD"
          initialGroups={DASHBOARD_GROUPS}
        />
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: /Export CSV/i }));
    await waitFor(() => {
      expect(clickedLinks).toEqual([
        {
          href: "blob:https://ledgersplit.local/dash-csv",
          download: "ledgersplit-apt-4b-2026-10.csv",
        },
      ]);
    });
    const reportCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith("/api/expenses/report"),
    );
    expect(reportCalls[0]?.[0]).toBe(
      "/api/expenses/report?cycleSlug=2026-10&groupId=grp-apt4b",
    );
  });

  it("triggers scoped /api/expenses/report client CSV download from Expenses", async () => {
    const user = userEvent.setup();
    mockPathname = "/expenses";
    mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");

    const fetchMock = vi.fn<typeof fetch>(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/expenses/report")) {
        return new Response(
          JSON.stringify({
            data: [SAMPLE_EXPENSE_REPORT_ROW],
            meta: {
              truncated: false,
              totalCount: 1,
              limit: 1000,
              lastSyncedAt: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    URL.createObjectURL = vi
      .fn()
      .mockReturnValue("blob:https://ledgersplit.local/exp-csv");
    URL.revokeObjectURL = vi.fn();

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <ExpensesClient
          currentUserId="u-alex"
          userBaseCurrency="USD"
          personalShareCapCents={null}
          initialGroups={EXPENSE_GROUPS}
          initialExpenses={[]}
          initialSettlements={[]}
          initialBillingCycles={[]}
        />
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: /Export CSV/i }));
    await waitFor(() => {
      expect(clickedLinks).toEqual([
        {
          href: "blob:https://ledgersplit.local/exp-csv",
          download: "ledgersplit-all-groups-2026-11.csv",
        },
      ]);
    });
    const reportCalls = fetchMock.mock.calls.filter(([u]) =>
      String(u).startsWith("/api/expenses/report"),
    );
    expect(reportCalls[0]?.[0]).toBe("/api/expenses/report?cycleSlug=2026-11");
  });

  it("triggers full-history CSV and JSON downloads from Settings via /api/expenses/report", async () => {
    const user = userEvent.setup();
    mockPathname = "/settings";

    const fetchMock = vi.fn<typeof fetch>(async (input: RequestInfo | URL) => {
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
      if (url === "/api/expenses/report") {
        return new Response(
          JSON.stringify({
            data: [SAMPLE_EXPENSE_REPORT_ROW],
            meta: {
              truncated: false,
              totalCount: 1,
              limit: 1000,
              lastSyncedAt: null,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const createObjectURLMock = vi
      .fn()
      .mockReturnValueOnce("blob:https://ledgersplit.local/csv-1")
      .mockReturnValueOnce("blob:https://ledgersplit.local/json-2");
    const revokeObjectURLMock = vi.fn();
    URL.createObjectURL = createObjectURLMock;
    URL.revokeObjectURL = revokeObjectURLMock;

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <SettingsClient {...SETTINGS_PROPS} />
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: "CSV" }));
    await user.click(screen.getByRole("button", { name: "JSON" }));

    await waitFor(() => {
      expect(clickedLinks).toEqual([
        {
          href: "blob:https://ledgersplit.local/csv-1",
          download: "ledgersplit-export.csv",
        },
        {
          href: "blob:https://ledgersplit.local/json-2",
          download: "ledgersplit-export.json",
        },
      ]);
    });

    const exportCalls = fetchMock.mock.calls.filter(
      ([u]) => String(u) === "/api/expenses/report",
    );
    expect(exportCalls[0]?.[0]).toBe("/api/expenses/report");
    expect(exportCalls[1]?.[0]).toBe("/api/expenses/report");
    await waitFor(
      () => {
        expect(revokeObjectURLMock).toHaveBeenCalledWith(
          "blob:https://ledgersplit.local/csv-1",
        );
        expect(revokeObjectURLMock).toHaveBeenCalledWith(
          "blob:https://ledgersplit.local/json-2",
        );
      },
      { timeout: 2500 },
    );
  });

  it("shows a Nothing to export info toast instead of Export failed when /api/expenses/report returns 404", async () => {
    const user = userEvent.setup();
    mockPathname = "/settings";

    const fetchMock = vi.fn<typeof fetch>(async (input: RequestInfo | URL) => {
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
      return new Response(
        JSON.stringify({
          error: "Record not found",
          code: "RECORD_NOT_FOUND",
        }),
        { status: 404, headers: { "content-type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <SettingsClient {...SETTINGS_PROPS} />
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: "CSV" }));

    expect(await screen.findByText("Nothing to export")).toBeInTheDocument();
    expect(
      screen.getByText("No matching expenses found for this period."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Export failed")).not.toBeInTheDocument();
    expect(clickedLinks).toEqual([]);
  });

  it("shows an error toast when /api/expenses/report returns 500", async () => {
    const user = userEvent.setup();
    mockPathname = "/settings";

    const fetchMock = vi.fn<typeof fetch>(async () => {
      return new Response(
        JSON.stringify({ error: "Export service unavailable" }),
        { status: 500, headers: { "content-type": "application/json" } },
      );
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(
      <AppShell
        groups={SHELL_GROUPS}
        user={{
          id: "u-alex",
          fullName: "Alex Rivera",
          email: "alex@example.com",
        }}
      >
        <SettingsClient {...SETTINGS_PROPS} />
      </AppShell>,
    );

    await user.click(screen.getByRole("button", { name: "CSV" }));

    expect(await screen.findByText("Export failed")).toBeInTheDocument();
    expect(screen.getByText("Export service unavailable")).toBeInTheDocument();
    expect(clickedLinks).toEqual([]);
  });
});
