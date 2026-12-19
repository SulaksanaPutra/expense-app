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

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    replace: replaceMock,
    push: pushMock,
    refresh: refreshMock,
    prefetch: vi.fn(),
  }),
  usePathname: () => "/settings",
  useSearchParams: () => new URLSearchParams("group=all&cycle=2026-11"),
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
import type { SecuritySessionsResource } from "@/dto/security-sessions";
import type { SettlementHandleResource as SettlementHandleItem } from "@/dto/settlement-handles";
import type { UserSettingResource } from "@/dto/user-settings";
import type { ShellUserResource } from "@/dto/shell";
import type { SettingsClientProps } from "@/app/(app)/settings/components/settings-client";

const originalFetch = globalThis.fetch;
const TS = "2026-11-01T10:00:00.000Z";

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

const PROFILE_SUMMARY: SettingsClientProps["profileSummary"] = {
  id: "u-jordan",
  fullName: "Jordan Doe",
  email: "jordan.davis@fastmail.com",
  avatarUrl: null,
  displayCurrency: "USD",
  personalShareCapCents: 160_000,
};

const INITIAL_USER_SETTINGS: UserSettingResource = {
  userId: "u-jordan",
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

const INITIAL_HANDLES: SettlementHandleItem[] = [
  {
    id: "sh-venmo",
    userId: "u-jordan",
    provider: "VENMO",
    handle: "@jordan-davis",
    displayNote: "Personal Venmo",
    isDefault: true,
    createdAt: "2026-11-01T10:00:00.000Z",
    updatedAt: "2026-11-01T10:00:00.000Z",
  },
  {
    id: "sh-zelle",
    userId: "u-jordan",
    provider: "ZELLE",
    handle: "+1 (415) 890-3412",
    displayNote: null,
    isDefault: false,
    createdAt: "2026-11-02T10:00:00.000Z",
    updatedAt: "2026-11-02T10:00:00.000Z",
  },
];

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
    members: [{ id: "u-jordan", fullName: "Jordan Doe", sharePercentage: 100 }],
  },
];

const SHELL_USER: ShellUserResource & { autoIncludeInExpenses?: boolean } = {
  id: "u-jordan",
  fullName: "Jordan Doe",
  email: "jordan.davis@fastmail.com",
  displayCurrency: "USD",
  baseCurrency: "USD",
  personalShareCapCents: 160_000,
  autoIncludeInExpenses: true,
};

function renderSettings(handles: SettlementHandleItem[] = INITIAL_HANDLES) {
  return render(
    <AppShell groups={SHELL_GROUPS} user={SHELL_USER} initialGroupId="all">
      <SettingsClient
        profileSummary={PROFILE_SUMMARY}
        initialUserSettings={INITIAL_USER_SETTINGS}
        initialSettlementHandles={handles}
        accountStatus={EMPTY_ACCOUNT_STATUS}
        initialSecurity={DEFAULT_SECURITY}
        groupCount={1}
      />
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

describe("Settings — Settlement Handles CRUD UI, Modal & Default Menu", () => {
  it("renders Settlement Handles card with Default badge only on the active default handle", () => {
    renderSettings();

    const card = screen.getByTestId("settlement-handles-card");
    expect(
      within(card).getByRole("heading", { name: "Settlement Handles" }),
    ).toBeInTheDocument();

    const venmoRow = screen.getByTestId("settlement-handle-row-sh-venmo");
    const zelleRow = screen.getByTestId("settlement-handle-row-sh-zelle");

    expect(venmoRow).toHaveAttribute("data-default", "true");
    expect(within(venmoRow).getByText("Venmo")).toBeInTheDocument();
    expect(within(venmoRow).getByText("Default")).toBeInTheDocument();
    expect(within(venmoRow).getByText("@jordan-davis")).toBeInTheDocument();

    expect(zelleRow).toHaveAttribute("data-default", "false");
    expect(within(zelleRow).getByText("Zelle")).toBeInTheDocument();
    expect(within(zelleRow).queryByText("Default")).not.toBeInTheDocument();
    expect(within(zelleRow).getByText("+1 (415) 890-3412")).toBeInTheDocument();
  });

  it("adds a new Cash App handle via Add Settlement Handle modal and moves Default badge when toggled on", async () => {
    const user = userEvent.setup({ delay: null });
    const createdHandle: SettlementHandleItem = {
      id: "sh-cashapp",
      userId: "u-jordan",
      provider: "CASH_APP",
      handle: "$jordandavis",
      displayNote: "Main Cash App",
      isDefault: true,
      createdAt: "2026-11-03T10:00:00.000Z",
      updatedAt: "2026-11-03T10:00:00.000Z",
    };

    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: createdHandle,
          meta: {
            handles: [
              createdHandle,
              { ...INITIAL_HANDLES[0], isDefault: false },
              INITIAL_HANDLES[1],
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderSettings();

    await user.click(screen.getByRole("button", { name: /Add Handle/i }));

    const dialog = screen.getByRole("dialog", {
      name: "Add Settlement Handle",
    });
    expect(dialog).toBeInTheDocument();

    // Select Cash App provider
    const providerTrigger = within(dialog).getByRole("button", {
      name: /Provider/i,
    });
    await user.click(providerTrigger);
    await user.click(within(dialog).getByRole("option", { name: "Cash App" }));

    // Fill Handle / Account Tag & Display Note
    await user.type(
      within(dialog).getByLabelText(/Handle \/ Account Tag/i),
      "$jordandavis",
    );
    await user.type(
      within(dialog).getByLabelText(/Display Note/i),
      "Main Cash App",
    );

    // Toggle Set as default handle ON
    const defaultSwitch = within(dialog).getByRole("switch", {
      name: /Set as default handle/i,
    });
    expect(defaultSwitch).toHaveAttribute("aria-checked", "false");
    await user.click(defaultSwitch);
    expect(defaultSwitch).toHaveAttribute("aria-checked", "true");

    // Delete button should not appear in Add mode
    expect(
      within(dialog).queryByRole("button", { name: /^Delete$/i }),
    ).not.toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "Save Handle" }),
    );

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/settings/handles",
        expect.objectContaining({
          method: "POST",
        }),
      );
    });

    const postCall = fetchStub.mock.calls.find(
      ([u, init]) =>
        String(u) === "/api/settings/handles" && init?.method === "POST",
    );
    const sentBody = JSON.parse(String(postCall?.[1]?.body));
    expect(sentBody).toEqual({
      provider: "CASH_APP",
      handle: "$jordandavis",
      displayNote: "Main Cash App",
      isDefault: true,
    });

    // Cash App row now carries the exclusive Default badge
    const cashAppRow = screen.getByTestId("settlement-handle-row-sh-cashapp");
    const venmoRow = screen.getByTestId("settlement-handle-row-sh-venmo");
    expect(within(cashAppRow).getByText("Default")).toBeInTheDocument();
    expect(within(venmoRow).queryByText("Default")).not.toBeInTheDocument();
  }, 15_000);

  it("switches default handle via ⋮ menu Set as Default action", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: { ...INITIAL_HANDLES[1], isDefault: true },
          meta: {
            handles: [
              { ...INITIAL_HANDLES[1], isDefault: true },
              { ...INITIAL_HANDLES[0], isDefault: false },
            ],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderSettings();

    const zelleTrigger = screen.getByRole("button", {
      name: "Actions for Zelle +1 (415) 890-3412",
    });
    await user.click(zelleTrigger);

    const setDefaultItem = screen.getByRole("menuitem", {
      name: "Set as Default",
    });
    await user.click(setDefaultItem);

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/settings/handles/sh-zelle/default",
        expect.objectContaining({
          method: "POST",
        }),
      );
    });

    const zelleRow = screen.getByTestId("settlement-handle-row-sh-zelle");
    const venmoRow = screen.getByTestId("settlement-handle-row-sh-venmo");
    expect(within(zelleRow).getByText("Default")).toBeInTheDocument();
    expect(within(venmoRow).queryByText("Default")).not.toBeInTheDocument();
  }, 15_000);

  it("edits and deletes a handle via ⋮ menu and Edit Settlement Handle modal", async () => {
    const user = userEvent.setup({ delay: null });
    const updatedVenmo: SettlementHandleItem = {
      ...INITIAL_HANDLES[0],
      handle: "@jordan-updated",
    };

    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: updatedVenmo,
          meta: {
            handles: [updatedVenmo, INITIAL_HANDLES[1]],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
      new Response(
        JSON.stringify({
          data: {
            deletedHandleId: "sh-venmo",
            handles: [INITIAL_HANDLES[1]],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderSettings();

    // Open Edit Handle via ⋮ menu
    await user.click(
      screen.getByRole("button", { name: "Actions for Venmo @jordan-davis" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit Handle" }));

    const dialog = screen.getByRole("dialog", {
      name: "Edit Settlement Handle",
    });
    const handleInput = within(dialog).getByLabelText(
      /Handle \/ Account Tag/i,
    ) as HTMLInputElement;
    expect(handleInput.value).toBe("@jordan-davis");

    await user.clear(handleInput);
    await user.type(handleInput, "@jordan-updated");
    await user.click(
      within(dialog).getByRole("button", { name: "Save Handle" }),
    );

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/settings/handles/sh-venmo",
        expect.objectContaining({ method: "PATCH" }),
      );
    });
    expect(screen.getByText("@jordan-updated")).toBeInTheDocument();

    // Re-open Edit Handle modal and click Delete inside modal footer
    await user.click(
      screen.getByRole("button", { name: "Actions for Venmo @jordan-updated" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Edit Handle" }));

    const editDialog = screen.getByRole("dialog", {
      name: "Edit Settlement Handle",
    });
    await user.click(
      within(editDialog).getByRole("button", { name: "Delete" }),
    );

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/settings/handles/sh-venmo",
        expect.objectContaining({ method: "DELETE" }),
      );
    });

    expect(
      screen.queryByTestId("settlement-handle-row-sh-venmo"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("settlement-handle-row-sh-zelle"),
    ).toBeInTheDocument();
  }, 15_000);

  it("deletes a handle directly from the ⋮ menu and renders empty state when none remain", async () => {
    const user = userEvent.setup({ delay: null });
    const fetchStub = stubFetch(
      new Response(
        JSON.stringify({
          data: {
            deletedHandleId: "sh-venmo",
            handles: [],
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    renderSettings([INITIAL_HANDLES[0]]);

    await user.click(
      screen.getByRole("button", { name: "Actions for Venmo @jordan-davis" }),
    );
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));

    await waitFor(() => {
      expect(fetchStub).toHaveBeenCalledWith(
        "/api/settings/handles/sh-venmo",
        expect.objectContaining({ method: "DELETE" }),
      );
    });

    expect(
      screen.getByText(/No settlement handles configured yet/i),
    ).toBeInTheDocument();
  }, 15_000);
});

describe("404 RECORD_NOT_FOUND empty-collection contract", () => {
  it("normalizes canonical 404 RECORD_NOT_FOUND empty responses", async () => {
    const res = emptyCollectionResponse();
    expect(res.status).toBe(404);
    const body = (await res.json()) as { code?: string };
    expect(body.code).toBe("RECORD_NOT_FOUND");
  });
});
