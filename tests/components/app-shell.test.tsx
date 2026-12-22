// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const replaceMock = vi.fn();
const pushMock = vi.fn();
let mockPathname = "/dashboard";
let mockSearchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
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

import { AppShell, type AppShellProps } from "@/components/shell/app-shell";
import { SIDEBAR_COLLAPSED_STORAGE_KEY } from "@/components/shell/active-group-context";
import { mergeShellSearchParams } from "@/components/shell/hooks/use-shell-url-state";
import {
  composeShellState,
  requestShellBootstrap,
} from "@/components/shell/utils/shell-bootstrap";
import type { ShellUserResource } from "@/dto/shell";
import {
  buildShellHref,
  formatCycleLabel,
  parseCycleParam,
  stepCycleSlug,
} from "@/utils/url-state";

const TEST_GROUPS: (ReturnType<typeof composeShellState>["groups"][number] & {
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
    id: "grp-apt-4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b-roommates",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    activeSplitCount: 4,
    members: [
      { id: "usr-1", fullName: "Jordan Davis" },
      { id: "usr-2", fullName: "Alex Lin" },
      { id: "usr-3", fullName: "Samira Patel" },
    ],
  },
  {
    id: "grp-tahoe",
    name: "Tahoe Ski Trip",
    slug: "tahoe-ski-trip",
    groupType: "TRIP",
    status: "ACTIVE",
    baseCurrency: "USD",
    activeSplitCount: 2,
    members: [
      { id: "usr-1", fullName: "Jordan Davis" },
      { id: "usr-4", fullName: "Elena Rostova" },
    ],
  },
  {
    id: "grp-archived",
    name: "Old Lease 2023",
    slug: "old-lease-2023",
    groupType: "RESIDENTIAL",
    status: "ARCHIVED",
    baseCurrency: "USD",
    activeSplitCount: 0,
    members: [{ id: "usr-1", fullName: "Jordan Davis" }],
  },
];

const TEST_USER: ShellUserResource = {
  id: "usr-1",
  fullName: "Jordan Doe",
  email: "jordan.doe@ledgersplit.app",
  displayCurrency: "USD",
};

const TEST_NOTIFICATIONS: NonNullable<
  AppShellProps["initialNotifications"]
>[number][] = [
  {
    id: "notif-1",
    type: "NEW_EXPENSE",
    title: 'Marcus Kim added "ConEdison Electric"',
    description: "$140.00 · Apartment 4B Shared",
    timestamp: "2h ago",
    unread: true,
    href: "/expenses?group=grp-apt-4b",
  },
  {
    id: "notif-2",
    type: "SETTLEMENT_CONFIRMATION",
    title: "Alex Lee marked $120.00 as settled",
    description: "Apartment 4B Shared",
    timestamp: "Nov 19",
    unread: false,
    href: "/dashboard?group=grp-apt-4b",
  },
];

function renderShell(
  overrides?: Partial<React.ComponentProps<typeof AppShell>>,
) {
  return render(
    <AppShell
      groups={TEST_GROUPS}
      user={TEST_USER}
      initialNotifications={TEST_NOTIFICATIONS}
      {...overrides}
    >
      <div>Page Body Content</div>
    </AppShell>,
  );
}

function createJsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockDefaultShellFetch() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    const parsed = new URL(url, "http://localhost");
    if (parsed.pathname === "/api/notifications") {
      return createJsonResponse({
        data: [],
        meta: { totalCount: 0, limit: 30, unreadCount: 0 },
      });
    }
    if (parsed.pathname === "/api/settlements") {
      return createJsonResponse({
        data: [],
        meta: {
          pagination: {
            page: 1,
            pageSize: 1,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          totalCount: 0,
        },
      });
    }
    if (parsed.pathname === "/api/expenses") {
      return createJsonResponse({
        data: [],
        meta: {
          pagination: {
            page: 1,
            pageSize: 1,
            totalItems: 0,
            totalPages: 1,
            hasNextPage: false,
            hasPreviousPage: false,
          },
          totalCount: 0,
        },
      });
    }
    if (parsed.pathname === "/api/auth/sign-out") {
      return createJsonResponse({ ok: true, redirectUrl: "/login" });
    }
    return createJsonResponse({ data: [] });
  });
}

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

beforeEach(() => {
  mockPathname = "/dashboard";
  mockSearchParams = new URLSearchParams();
  replaceMock.mockReset();
  pushMock.mockReset();
  window.localStorage.clear();
  mockDefaultShellFetch();
});

describe("URL State Helpers", () => {
  it("steps and formats billing cycles accurately across year boundaries", () => {
    expect(stepCycleSlug("2024-01", -1)).toBe("2023-12");
    expect(stepCycleSlug("2024-12", 1)).toBe("2025-01");
    expect(stepCycleSlug("2024-10", -1)).toBe("2024-09");
    expect(formatCycleLabel("2024-10")).toBe("October 2024");
  });

  it("validates group and cycle params and builds preserved hrefs", () => {
    expect(parseCycleParam("2026-11")).toBe("2026-11");
    expect(parseCycleParam("invalid", "2026-10")).toBe("2026-10");

    expect(
      buildShellHref("/expenses", { group: "grp-apt-4b", cycle: "2024-10" }),
    ).toBe("/expenses?group=grp-apt-4b&cycle=2024-10");

    expect(
      mergeShellSearchParams("/expenses", "q=coffee&group=all", {
        group: "grp-tahoe",
        cycle: "2024-10",
      }),
    ).toBe("/expenses?q=coffee&group=grp-tahoe&cycle=2024-10");
  });
});

describe("AppShell v2", () => {
  it("renders Sidebar without SHARED pill or LiveSyncPill, renders 5 nav items in exact order, highlights active route, and shows live non-archived group count", () => {
    mockPathname = "/expenses";
    renderShell();

    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(within(sidebar).queryByText("SHARED")).not.toBeInTheDocument();
    expect(screen.queryByText("Live Sync")).not.toBeInTheDocument();

    const nav = screen.getByRole("navigation", { name: "Primary" });
    const navLinks = within(nav).getAllByRole("link");
    expect(navLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/dashboard",
      "/expenses",
      "/split-groups",
      "/reports",
      "/settings",
    ]);

    const dashboardLink = within(nav).getByRole("link", { name: /Dashboard/i });
    const expensesLink = within(nav).getByRole("link", { name: /Expenses/i });
    const splitGroupsLink = within(nav).getByRole("link", {
      name: /Split Groups/i,
    });
    const reportsLink = within(nav).getByRole("link", { name: /Reports/i });
    const settingsLink = within(nav).getByRole("link", { name: /Settings/i });

    expect(expensesLink).toHaveAttribute("aria-current", "page");
    expect(expensesLink).toHaveClass(
      "bg-primary-container",
      "text-on-primary",
      "rounded-full",
    );
    expect(dashboardLink).not.toHaveAttribute("aria-current");
    expect(reportsLink).not.toHaveAttribute("aria-current");
    expect(settingsLink).toBeInTheDocument();
    // 2 non-archived groups (ARCHIVED excluded)
    expect(within(splitGroupsLink).getByText("2")).toBeInTheDocument();

    // ACTIVE GROUP card shows label and live split count pill
    expect(within(sidebar).getByText("ACTIVE GROUP")).toBeInTheDocument();
    expect(within(sidebar).getByText("6 splits")).toBeInTheDocument();
  });

  it("sets aria-current='page' and active styling on Reports for both /reports and nested /reports/[id] routes", () => {
    for (const route of ["/reports", "/reports/tpl-monthly-food"]) {
      mockPathname = route;
      renderShell();

      const nav = screen.getByRole("navigation", { name: "Primary" });
      const reportsLink = within(nav).getByRole("link", { name: /Reports/i });
      const dashboardLink = within(nav).getByRole("link", {
        name: /Dashboard/i,
      });
      const expensesLink = within(nav).getByRole("link", { name: /Expenses/i });
      const splitGroupsLink = within(nav).getByRole("link", {
        name: /Split Groups/i,
      });
      const settingsLink = within(nav).getByRole("link", { name: /Settings/i });

      expect(reportsLink).toHaveAttribute("aria-current", "page");
      expect(reportsLink).toHaveClass(
        "bg-primary-container",
        "text-on-primary",
        "rounded-full",
      );
      expect(dashboardLink).not.toHaveAttribute("aria-current");
      expect(expensesLink).not.toHaveAttribute("aria-current");
      expect(splitGroupsLink).not.toHaveAttribute("aria-current");
      expect(settingsLink).not.toHaveAttribute("aria-current");

      cleanup();
    }
  });

  it("toggles desktop sidebar collapse state and persists it to localStorage", async () => {
    const user = userEvent.setup();
    renderShell();

    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar).toHaveAttribute("data-collapsed", "false");

    const collapseBtn = screen.getByRole("button", {
      name: /Collapse Sidebar/i,
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");

    await user.click(collapseBtn);

    expect(sidebar).toHaveAttribute("data-collapsed", "true");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe(
      "true",
    );

    const nav = screen.getByRole("navigation", { name: "Primary" });
    const reportsLink = within(nav).getByRole("link", { name: "Reports" });
    expect(reportsLink).toHaveAttribute("aria-label", "Reports");
    expect(reportsLink).toHaveAttribute("title", "Reports");
    expect(reportsLink).toHaveClass("w-10", "justify-center", "px-0");

    const expandBtn = screen.getByRole("button", { name: /Expand Sidebar/i });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");

    await user.click(expandBtn);
    expect(sidebar).toHaveAttribute("data-collapsed", "false");
    expect(window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY)).toBe(
      "false",
    );
  });

  it("hydrates collapsed sidebar state from localStorage on mount with accessible labels and titles", () => {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, "true");
    renderShell();

    const sidebar = screen.getByTestId("desktop-sidebar");
    expect(sidebar).toHaveAttribute("data-collapsed", "true");
    expect(sidebar).toHaveClass("w-18");
    expect(
      screen.getByRole("button", { name: /Expand Sidebar/i }),
    ).toHaveAttribute("aria-expanded", "false");

    const nav = screen.getByRole("navigation", { name: "Primary" });
    const reportsLink = within(nav).getByRole("link", { name: "Reports" });
    expect(reportsLink).toHaveAttribute("aria-label", "Reports");
    expect(reportsLink).toHaveAttribute("title", "Reports");
  });

  it("opens and closes the mobile drawer via trigger, close button, Escape, and backdrop", async () => {
    const user = userEvent.setup();
    renderShell();

    expect(
      screen.queryByRole("dialog", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();

    const hamburger = screen.getByRole("button", {
      name: /Open navigation and group switcher/i,
    });
    expect(hamburger).toHaveAttribute("aria-expanded", "false");

    await user.click(hamburger);

    const drawer = screen.getByRole("dialog", { name: "Mobile navigation" });
    expect(drawer).toBeInTheDocument();
    expect(hamburger).toHaveAttribute("aria-expanded", "true");
    expect(
      within(drawer).getByRole("navigation", { name: "Mobile primary" }),
    ).toBeInTheDocument();

    // Close via close button
    await user.click(
      within(drawer).getByRole("button", { name: "Close navigation menu" }),
    );
    expect(
      screen.queryByRole("dialog", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();

    // Reopen and close via Escape key
    await user.click(hamburger);
    const reopenedDrawer = screen.getByRole("dialog", {
      name: "Mobile navigation",
    });
    fireEvent.keyDown(reopenedDrawer, { key: "Escape" });
    expect(
      screen.queryByRole("dialog", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();

    // Reopen and close via backdrop click
    await user.click(hamburger);
    const backdropDrawer = screen.getByRole("dialog", {
      name: "Mobile navigation",
    });
    fireEvent.click(backdropDrawer);
    expect(
      screen.queryByRole("dialog", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();
  });

  it("mirrors all 5 routes in exact order inside MobileDrawer, highlights nested /reports/[id], preserves query params, and closes on selecting Reports", async () => {
    const user = userEvent.setup();
    mockPathname = "/reports/tpl-monthly-food";
    mockSearchParams = new URLSearchParams("group=grp-apt-4b&cycle=2026-11");
    renderShell();

    await user.click(screen.getByRole("button", { name: /Open navigation/i }));

    const drawer = screen.getByRole("dialog", { name: "Mobile navigation" });
    const mobileNav = within(drawer).getByRole("navigation", {
      name: "Mobile primary",
    });
    const mobileLinks = within(mobileNav).getAllByRole("link");
    expect(mobileLinks.map((link) => link.getAttribute("href"))).toEqual([
      "/dashboard?group=grp-apt-4b&cycle=2026-11",
      "/expenses?group=grp-apt-4b&cycle=2026-11",
      "/split-groups?group=grp-apt-4b&cycle=2026-11",
      "/reports?group=grp-apt-4b&cycle=2026-11",
      "/settings?group=grp-apt-4b&cycle=2026-11",
    ]);

    const mobileReportsLink = within(mobileNav).getByRole("link", {
      name: /Reports/i,
    });
    expect(mobileReportsLink).toHaveAttribute("aria-current", "page");
    expect(mobileReportsLink).toHaveClass(
      "bg-primary-container",
      "text-on-primary",
      "rounded-full",
    );

    // Prevent jsdom navigation error while still exercising link click -> drawer close
    mobileReportsLink.addEventListener("click", (e) => e.preventDefault());
    await user.click(mobileReportsLink);

    expect(
      screen.queryByRole("dialog", { name: "Mobile navigation" }),
    ).not.toBeInTheDocument();
  });

  it("keeps MobileBottomNav unchanged with Home, Expenses, + Add, Groups, and Settings (no Reports)", () => {
    const originalMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });

    try {
      mockPathname = "/reports";
      mockSearchParams = new URLSearchParams("group=grp-apt-4b&cycle=2026-11");
      renderShell();

      const bottomNav = screen.getByRole("navigation", {
        name: "Mobile primary navigation",
      });
      const bottomLinks = within(bottomNav).getAllByRole("link");
      expect(bottomLinks.map((link) => link.textContent)).toEqual([
        "Home",
        "Expenses",
        "Groups",
        "Settings",
      ]);
      expect(bottomLinks.map((link) => link.getAttribute("href"))).toEqual([
        "/dashboard?group=grp-apt-4b&cycle=2026-11",
        "/expenses?group=grp-apt-4b&cycle=2026-11",
        "/split-groups?group=grp-apt-4b&cycle=2026-11",
        "/settings?group=grp-apt-4b&cycle=2026-11",
      ]);
      expect(
        within(bottomNav).getByRole("button", { name: "Add Expense" }),
      ).toBeInTheDocument();
      expect(
        within(bottomNav).queryByRole("link", { name: /Reports/i }),
      ).not.toBeInTheDocument();
    } finally {
      Object.defineProperty(window, "matchMedia", {
        writable: true,
        configurable: true,
        value: originalMatchMedia,
      });
    }
  });

  it("renders full All Groups label in mobile TopBar without overly narrow max-width truncation across routes", () => {
    const routes = [
      "/dashboard",
      "/expenses",
      "/split-groups",
      "/reports",
      "/reports/tpl-monthly-food",
      "/settings",
    ];

    for (const route of routes) {
      mockPathname = route;
      mockSearchParams = new URLSearchParams("group=all&cycle=2026-11");
      renderShell({ initialGroupId: "all" });

      const header = document.querySelector("header");
      expect(header).not.toBeNull();

      const mobileGroupBtn = within(header!).getByRole("button", {
        name: /Open navigation and group switcher/i,
      });
      expect(mobileGroupBtn).toHaveTextContent("All Groups");
      expect(mobileGroupBtn).toHaveClass("max-w-36", "shrink-0");
      expect(mobileGroupBtn).not.toHaveClass("max-w-24", "shrink");

      if (route === "/settings") {
        expect(
          within(header!).queryByRole("group", {
            name: "Billing cycle picker",
          }),
        ).not.toBeInTheDocument();
      } else {
        expect(
          within(header!).getByRole("group", { name: "Billing cycle picker" }),
        ).toBeInTheDocument();
      }
      expect(
        within(header!).getByRole("button", { name: "User profile menu" }),
      ).toBeInTheDocument();

      cleanup();
    }
  });

  it("omits the Billing cycle picker on /settings while rendering it on /dashboard", () => {
    mockPathname = "/settings";
    renderShell();
    expect(
      screen.queryByRole("group", { name: "Billing cycle picker" }),
    ).not.toBeInTheDocument();

    cleanup();

    mockPathname = "/dashboard";
    renderShell();
    expect(
      screen.getByRole("group", { name: "Billing cycle picker" }),
    ).toBeInTheDocument();
  });

  it("updates ?group= and ?cycle= URL params and preserves them across nav links including Reports", async () => {
    const user = userEvent.setup();
    mockPathname = "/dashboard";
    mockSearchParams = new URLSearchParams("cycle=2024-10&q=groceries");
    renderShell();

    // Switch Active Group in Sidebar
    const groupTrigger = screen.getByRole("button", { name: /Active Group/i });
    await user.click(groupTrigger);
    await user.click(screen.getByRole("option", { name: /Apt 4B Roommates/i }));

    expect(replaceMock).toHaveBeenCalledWith(
      "/dashboard?cycle=2024-10&q=groceries&group=grp-apt-4b",
      { scroll: false },
    );

    // Verify both prev and next billing cycle buttons render visibly
    const cyclePickerGroup = screen.getByRole("group", {
      name: "Billing cycle picker",
    });
    const prevCycleBtn = within(cyclePickerGroup).getByRole("button", {
      name: "Previous billing cycle",
    });
    const nextCycleBtn = within(cyclePickerGroup).getByRole("button", {
      name: "Next billing cycle",
    });

    // Step Cycle Picker backward (2024-10 -> 2024-09)
    await user.click(prevCycleBtn);
    expect(replaceMock).toHaveBeenLastCalledWith(
      "/dashboard?cycle=2024-09&q=groceries&group=grp-apt-4b",
      { scroll: false },
    );

    // Step Cycle Picker forward (2024-09 -> 2024-10)
    await user.click(nextCycleBtn);
    expect(replaceMock).toHaveBeenLastCalledWith(
      "/dashboard?cycle=2024-10&q=groceries&group=grp-apt-4b",
      { scroll: false },
    );

    // Step back again so downstream nav link assertions test 2024-09
    await user.click(prevCycleBtn);

    // Verify all 5 navigation links preserve both ?group= and ?cycle=
    const nav = screen.getByRole("navigation", { name: "Primary" });
    expect(
      within(nav).getByRole("link", { name: /Dashboard/i }),
    ).toHaveAttribute("href", "/dashboard?group=grp-apt-4b&cycle=2024-09");
    expect(
      within(nav).getByRole("link", { name: /Expenses/i }),
    ).toHaveAttribute("href", "/expenses?group=grp-apt-4b&cycle=2024-09");
    expect(
      within(nav).getByRole("link", { name: /Split Groups/i }),
    ).toHaveAttribute("href", "/split-groups?group=grp-apt-4b&cycle=2024-09");
    expect(within(nav).getByRole("link", { name: /Reports/i })).toHaveAttribute(
      "href",
      "/reports?group=grp-apt-4b&cycle=2024-09",
    );
    expect(
      within(nav).getByRole("link", { name: /Settings/i }),
    ).toHaveAttribute("href", "/settings?group=grp-apt-4b&cycle=2024-09");

    // Also switch cycle via Select dropdown
    const cycleSelect = screen.getByRole("button", {
      name: /Select billing cycle/i,
    });
    await user.click(cycleSelect);
    await user.click(screen.getByRole("option", { name: "October 2024" }));

    expect(replaceMock).toHaveBeenLastCalledWith(
      "/dashboard?cycle=2024-10&q=groceries&group=grp-apt-4b",
      { scroll: false },
    );
  });

  it("preserves ?group= and ?cycle= when switching ACTIVE GROUP or stepping Cycle on /reports and /reports/[id]", async () => {
    const user = userEvent.setup();

    for (const route of ["/reports", "/reports/tpl-monthly-food"]) {
      mockPathname = route;
      mockSearchParams = new URLSearchParams("cycle=2026-11&group=all");
      replaceMock.mockReset();
      renderShell();

      // Switch Active Group -> updates URL on current Reports route
      await user.click(screen.getByRole("button", { name: /Active Group/i }));
      await user.click(screen.getByRole("option", { name: /Tahoe Ski Trip/i }));
      expect(replaceMock).toHaveBeenLastCalledWith(
        `${route}?cycle=2026-11&group=grp-tahoe`,
        { scroll: false },
      );

      // Step Cycle backward -> preserves group on current Reports route
      const cyclePickerGroup = screen.getByRole("group", {
        name: "Billing cycle picker",
      });
      await user.click(
        within(cyclePickerGroup).getByRole("button", {
          name: "Previous billing cycle",
        }),
      );
      expect(replaceMock).toHaveBeenLastCalledWith(
        `${route}?cycle=2026-10&group=grp-tahoe`,
        { scroll: false },
      );

      // Cross-route nav links carry updated scope
      const nav = screen.getByRole("navigation", { name: "Primary" });
      expect(
        within(nav).getByRole("link", { name: /Dashboard/i }),
      ).toHaveAttribute("href", "/dashboard?group=grp-tahoe&cycle=2026-10");
      expect(
        within(nav).getByRole("link", { name: /Expenses/i }),
      ).toHaveAttribute("href", "/expenses?group=grp-tahoe&cycle=2026-10");
      expect(
        within(nav).getByRole("link", { name: /Reports/i }),
      ).toHaveAttribute("href", "/reports?group=grp-tahoe&cycle=2026-10");

      cleanup();
    }
  });

  it("supports Notifications popover All | Unread filtering and Mark all read", async () => {
    const user = userEvent.setup();
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input, init) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const parsed = new URL(url, "http://localhost");
        if (
          parsed.pathname.startsWith("/api/notifications") &&
          (init?.method === "PATCH" || init?.method === "POST")
        ) {
          return createJsonResponse({ data: { updated: 1 } });
        }
        if (parsed.pathname === "/api/notifications") {
          return createJsonResponse({
            data: [],
            meta: { totalCount: 0, limit: 30, unreadCount: 0 },
          });
        }
        if (parsed.pathname === "/api/settlements") {
          return createJsonResponse({
            data: [],
            meta: { totalCount: 0 },
          });
        }
        return createJsonResponse({ data: [] });
      });
    try {
      renderShell();

      const bellBtn = screen.getByRole("button", {
        name: "Notifications (1 unread)",
      });
      expect(screen.getByTestId("notification-unread-dot")).toBeInTheDocument();

      await user.click(bellBtn);
      const popover = screen.getByRole("region", { name: "Notifications" });

      // Both read and unread items visible under "All"
      expect(within(popover).getByText("1 unread")).toBeInTheDocument();
      expect(
        within(popover).getByText(/Marcus Kim added "ConEdison Electric"/i),
      ).toBeInTheDocument();
      expect(
        within(popover).getByText(/Alex Lee marked \$120\.00 as settled/i),
      ).toBeInTheDocument();

      // Filter to "Unread (1)" -> only unread item visible
      const unreadTab = within(popover).getByRole("tab", {
        name: "Unread (1)",
      });
      await user.click(unreadTab);
      expect(
        within(popover).getByText(/Marcus Kim added "ConEdison Electric"/i),
      ).toBeInTheDocument();
      expect(
        within(popover).queryByText(/Alex Lee marked \$120\.00 as settled/i),
      ).not.toBeInTheDocument();

      // Mark all read clears unread count, removes dot, and shows empty unread state
      await user.click(
        within(popover).getByRole("button", { name: "Mark all read" }),
      );
      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("notification-unread-dot"),
      ).not.toBeInTheDocument();
      expect(
        within(popover).getByText("No unread notifications."),
      ).toBeInTheDocument();
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it("opens User Account menu with user info, Display Currency, navigation links, shortcuts, export, and Sign Out", async () => {
    const user = userEvent.setup();
    renderShell({
      user: {
        id: "usr-1",
        fullName: "Jordan Doe",
        email: "jordan.doe@ledgersplit.app",
        displayCurrency: "EUR",
      },
      initialCycle: "2026-11",
    });

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.toString()
              : input.url;
        const parsed = new URL(url, "http://localhost");
        if (parsed.pathname === "/api/auth/sign-out") {
          return createJsonResponse({ ok: true, redirectUrl: "/login" });
        }
        if (parsed.pathname === "/api/notifications") {
          return createJsonResponse({
            data: [],
            meta: { totalCount: 0, limit: 30, unreadCount: 0 },
          });
        }
        return createJsonResponse({ data: [] });
      });

    const profileTrigger = screen.getByRole("button", {
      name: "User profile menu",
    });

    await user.click(profileTrigger);
    const menu = screen.getByRole("menu", { name: "User account menu" });

    expect(within(menu).getByText("Jordan Doe")).toBeInTheDocument();
    expect(
      within(menu).getByText("jordan.doe@ledgersplit.app"),
    ).toBeInTheDocument();
    expect(within(menu).getByText("Display Currency")).toBeInTheDocument();
    expect(within(menu).getByText("EUR (€)")).toBeInTheDocument();

    // Account & Profile navigates to /settings
    await user.click(
      within(menu).getByRole("menuitem", { name: /Account & Profile/i }),
    );
    expect(pushMock).toHaveBeenCalledWith("/settings?cycle=2026-11");

    // Reopen and click Settings
    await user.click(profileTrigger);
    const menu2 = screen.getByRole("menu", { name: "User account menu" });
    await user.click(within(menu2).getByRole("menuitem", { name: "Settings" }));
    expect(pushMock).toHaveBeenLastCalledWith("/settings?cycle=2026-11");

    // Reopen and click Keyboard Shortcuts (⌘K) -> opens Quick Search dialog
    await user.click(profileTrigger);
    const menu3 = screen.getByRole("menu", { name: "User account menu" });
    await user.click(
      within(menu3).getByRole("menuitem", { name: /Keyboard Shortcuts/i }),
    );
    expect(
      screen.getByRole("dialog", { name: "Quick Search" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close dialog" }));

    // Reopen and click Export Monthly Ledger
    await user.click(profileTrigger);
    const menu4 = screen.getByRole("menu", { name: "User account menu" });
    await user.click(
      within(menu4).getByRole("menuitem", { name: /Export Monthly Ledger/i }),
    );
    expect(screen.getByText("Export started")).toBeInTheDocument();

    // Reopen and click Sign Out
    await user.click(profileTrigger);
    const menu5 = screen.getByRole("menu", { name: "User account menu" });
    await user.click(within(menu5).getByRole("menuitem", { name: "Sign Out" }));
    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/auth/sign-out",
      expect.objectContaining({ method: "POST" }),
    );
    fetchSpy.mockRestore();
  });

  it("supports Global Search Cmd+K trigger and Add Expense CTA", async () => {
    const user = userEvent.setup();
    const onAddExpense = vi.fn();
    renderShell({ onAddExpense });

    // Add Expense CTA
    await user.click(screen.getByRole("button", { name: "Add Expense" }));
    expect(onAddExpense).toHaveBeenCalledTimes(1);

    // Cmd+K Global Search
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    const searchDialog = screen.getByRole("dialog", { name: "Quick Search" });
    expect(searchDialog).toBeInTheDocument();
    await user.click(
      within(searchDialog).getByRole("button", { name: /Tahoe Ski Trip/i }),
    );
    expect(pushMock).toHaveBeenCalledWith("/split-groups?group=grp-tahoe");
  });
});

describe("Shell Bootstrap Composition", () => {
  it("composes active groups with membership status, user settings defaults, and notifications", () => {
    const composed = composeShellState({
      shell: {
        user: {
          id: "usr-1",
          fullName: "Jordan Doe",
          email: "jordan.doe@ledgersplit.app",
          avatarUrl: null,
          displayCurrency: "USD",
          baseCurrency: "USD",
          personalShareCapCents: 50_000,
        },
        memberships: [
          {
            groupId: "grp-apt-4b",
            role: "ADMIN",
            status: "ACTIVE",
            sharePercentage: 50,
            shareUnits: 1,
            joinedAt: "2026-01-01T00:00:00Z",
          },
        ],
      },
      groups: [
        {
          id: "grp-apt-4b",
          name: "Apt 4B Roommates",
          slug: "apt-4b-roommates",
          groupType: "RESIDENTIAL",
          category: "HOME",
          status: "ACTIVE",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          cycleResetDay: 1,
          tripAutoArchiveEnabled: false,
          tripAutoArchiveDays: 30,
          residentialLeasePromptEnabled: false,
          zeroBalanceSince: null,
          leasePromptSnoozedUntil: null,
          archivedAt: null,
          archivedBy: null,
          inviteToken: "tok-1",
          inviteTokenVersion: 1,
          createdBy: "usr-1",
          currentUserRole: "ADMIN",
          createdAt: "2026-01-01T00:00:00Z",
          updatedAt: "2026-01-01T00:00:00Z",
        },
        {
          id: "grp-archived",
          name: "Old Lease 2023",
          slug: "old-lease-2023",
          groupType: "RESIDENTIAL",
          category: "HOME",
          status: "ARCHIVED",
          baseCurrency: "USD",
          splitMode: "EQUAL",
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          cycleResetDay: 1,
          tripAutoArchiveEnabled: false,
          tripAutoArchiveDays: 30,
          residentialLeasePromptEnabled: false,
          zeroBalanceSince: null,
          leasePromptSnoozedUntil: null,
          archivedAt: "2025-01-01T00:00:00Z",
          archivedBy: "usr-1",
          inviteToken: "tok-2",
          inviteTokenVersion: 1,
          createdBy: "usr-1",
          currentUserRole: "ADMIN",
          createdAt: "2023-01-01T00:00:00Z",
          updatedAt: "2025-01-01T00:00:00Z",
        },
      ],
      userSettings: {
        userId: "usr-1",
        autoIncludeInExpenses: false,
        notificationPrefs: {
          newExpenseAdded: true,
          settlementRecorded: true,
          cycleCloseReminder: true,
          monthlySummaryDigest: false,
          smsNudgesOptIn: false,
          autoSettlementReminders: true,
          defaultSplitMethod: "PERCENTAGE",
        },
        updatedAt: "2026-01-01T00:00:00Z",
      },
      notifications: [
        {
          id: "notif-1",
          type: "NEW_EXPENSE",
          title: "New expense",
          description: "$50.00",
          deltaCents: 5000,
          currency: "USD",
          href: "/expenses",
          isRead: false,
          unread: true,
          timestamp: "2026-01-02T00:00:00Z",
          createdAt: "2026-01-02T00:00:00Z",
        },
      ],
    });

    expect(composed.user).toMatchObject({
      id: "usr-1",
      autoIncludeInExpenses: false,
      defaultSplitMethod: "PERCENTAGE",
      defaultPaymentRail: "VENMO",
    });
    expect(composed.groups).toHaveLength(1);
    expect(composed.groups[0]).toMatchObject({
      id: "grp-apt-4b",
      currentUserRole: "ADMIN",
      currentUserStatus: "ACTIVE",
      activeSplitCount: 0,
    });
    expect(composed.notifications).toHaveLength(1);
  });

  it("fetches /api/shell, /api/groups, /api/settings/user, and /api/notifications in parallel", async () => {
    const requestedUrls: string[] = [];
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        if (url === "/api/shell") {
          return new Response(
            JSON.stringify({
              data: {
                user: {
                  id: "usr-1",
                  fullName: "Jordan Doe",
                  email: "jordan.doe@ledgersplit.app",
                  avatarUrl: null,
                  displayCurrency: "USD",
                  baseCurrency: "USD",
                  personalShareCapCents: null,
                },
                memberships: [
                  {
                    groupId: "grp-1",
                    role: "MEMBER",
                    status: "ACTIVE",
                    sharePercentage: 50,
                    shareUnits: 1,
                    joinedAt: "2026-01-01T00:00:00Z",
                  },
                ],
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/groups") {
          return new Response(
            JSON.stringify({
              data: [
                {
                  id: "grp-1",
                  name: "Trip",
                  slug: "trip",
                  groupType: "TRIP",
                  category: "TRIP",
                  status: "ACTIVE",
                  baseCurrency: "USD",
                  splitMode: "EQUAL",
                  operationalBudgetCents: null,
                  billingCycleAnchorDay: 1,
                  cycleResetDay: 1,
                  tripAutoArchiveEnabled: false,
                  tripAutoArchiveDays: 30,
                  residentialLeasePromptEnabled: false,
                  zeroBalanceSince: null,
                  leasePromptSnoozedUntil: null,
                  archivedAt: null,
                  archivedBy: null,
                  inviteToken: "tok",
                  inviteTokenVersion: 1,
                  createdBy: "usr-1",
                  currentUserRole: "MEMBER",
                  createdAt: "2026-01-01T00:00:00Z",
                  updatedAt: "2026-01-01T00:00:00Z",
                },
              ],
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        if (url === "/api/settings/user") {
          return new Response(
            JSON.stringify({ error: "Not found", code: "RECORD_NOT_FOUND" }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ error: "Not found", code: "RECORD_NOT_FOUND" }),
          { status: 404, headers: { "Content-Type": "application/json" } },
        );
      });

    try {
      const state = await requestShellBootstrap();
      expect(requestedUrls).toEqual([
        "/api/shell",
        "/api/groups",
        "/api/settings/user",
        "/api/notifications?limit=25",
      ]);
      expect(state.user?.id).toBe("usr-1");
      expect(state.user?.defaultSplitMethod).toBe("EQUAL");
      expect(state.groups).toHaveLength(1);
      expect(state.groups[0]?.currentUserStatus).toBe("ACTIVE");
      expect(state.notifications).toEqual([]);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
