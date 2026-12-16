// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
  usePathname: () => "/dashboard",
  useSearchParams: () => new URLSearchParams("group=grp-apt-4b&cycle=2026-11"),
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
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/utils/notifications";
import type { ShellGroupResource, ShellUserResource } from "@/dto/shell";

const GROUPS: (ShellGroupResource & { allowAnyMemberAddExpense?: boolean; requireReceiptOver100?: boolean; members?: Array<{ id: string; fullName: string; email?: string; avatarUrl?: string | null; sharePercentage?: number; shareUnits?: number }> })[] = [
  {
    id: "grp-apt-4b",
    name: "Apt 4B Roommates",
    slug: "apt-4b-roommates",
    groupType: "RESIDENTIAL",
    status: "ACTIVE",
    baseCurrency: "USD",
    activeSplitCount: 3,
    members: [
      { id: "usr-elena", fullName: "Elena Rostova" },
      { id: "usr-alex", fullName: "Alex Rivera" },
    ],
  },
];

const USER: ShellUserResource = {
  id: "usr-elena",
  fullName: "Elena Rostova",
  email: "elena@example.com",
};

describe("BFF Live Sync Notifications & Ledger Refresh", () => {
  beforeEach(() => {
    replaceMock.mockReset();
    pushMock.mockReset();
    refreshMock.mockReset();
    Object.defineProperty(window.navigator, "onLine", {
      configurable: true,
      value: true,
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it(
    "syncs live notifications from /api/realtime/events into TopBar Notification Bell with unread dot, single-item click, and Mark all read",
    { timeout: 15000 },
    async () => {
      const user = userEvent.setup();
      const liveNotifications = [
        {
          id: "notif-live-expense",
          type: "NEW_EXPENSE",
          title: "New Expense Logged",
          description: 'Alex added "Whole Foods" in Apt 4B ($90.00).',
          deltaCents: 4500,
          currency: "USD",
          href: "/expenses?group=grp-apt-4b&cycle=2026-11",
          isRead: false,
          unread: true,
          timestamp: "2026-11-27T12:00:00.000Z",
          createdAt: "2026-11-27T12:00:00.000Z",
        },
        {
          id: "notif-live-settlement",
          type: "SETTLEMENT_CONFIRMATION",
          title: "Settlement confirmed",
          description: "Alex recorded a $40.00 settlement in Apt 4B.",
          deltaCents: 4000,
          currency: "USD",
          href: "/dashboard?group=grp-apt-4b",
          isRead: false,
          unread: true,
          timestamp: "2026-11-27T12:05:00.000Z",
          createdAt: "2026-11-27T12:05:00.000Z",
        },
      ];

      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(async (input, init) => {
          const url = typeof input === "string" ? input : input.toString();
          if (url.startsWith("/api/realtime/events")) {
            return new Response(
              JSON.stringify({
                data: {
                  cursor: "2026-11-27T12:05:00.000Z",
                  notifications: liveNotifications,
                  unreadCount: 2,
                  ledgerUpdatedAt: "2026-11-27T12:05:00.000Z",
                  hasChanges: false,
                },
              }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          if (url === "/api/notifications" && init?.method === "PATCH") {
            return new Response(
              JSON.stringify({ data: { updatedCount: 1 } }),
              { status: 200, headers: { "Content-Type": "application/json" } },
            );
          }
          return new Response(
            JSON.stringify({
              data: liveNotifications,
              meta: { unreadCount: 2 },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        });

      const initialNotifications: NonNullable<AppShellProps["initialNotifications"]>[number][] = [
        {
          id: "notif-initial-1",
          type: "REMINDER_NUDGE",
          title: "Settlement reminder",
          description: "Alex sent you a reminder for $40.00.",
          timestamp: "Nov 27, 10:00 AM",
          createdAt: "2026-11-27T10:00:00.000Z",
          unread: true,
          href: "/dashboard?group=grp-apt-4b",
        },
      ];

      render(
        <AppShell
          groups={GROUPS}
          user={USER}
          initialNotifications={initialNotifications}
        >
          <div>Dashboard body</div>
        </AppShell>,
      );

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Notifications (3 unread)" }),
        ).toBeInTheDocument();
      });
      expect(screen.getByTestId("notification-unread-dot")).toBeInTheDocument();

      const bellBtn = screen.getByRole("button", {
        name: "Notifications (3 unread)",
      });
      await user.click(bellBtn);

      const popover = screen.getByRole("region", { name: "Notifications" });
      expect(within(popover).getByText("3 unread")).toBeInTheDocument();
      expect(within(popover).getByText("New Expense Logged")).toBeInTheDocument();
      expect(within(popover).getByText("Settlement confirmed")).toBeInTheDocument();
      expect(within(popover).getByText("Settlement reminder")).toBeInTheDocument();

      // Clicking a single notification marks it read and navigates to its href
      await user.click(
        within(popover).getByRole("button", { name: /New Expense Logged/i }),
      );
      expect(pushMock).toHaveBeenCalledWith(
        "/expenses?group=grp-apt-4b&cycle=2026-11",
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/notifications",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ ids: ["notif-live-expense"] }),
        }),
      );

      // Reopen bell -> 2 unread remaining, click Mark all read
      await user.click(
        screen.getByRole("button", { name: "Notifications (2 unread)" }),
      );
      const reopened = screen.getByRole("region", { name: "Notifications" });
      await user.click(
        within(reopened).getByRole("button", { name: "Mark all read" }),
      );

      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeInTheDocument();
      expect(
        screen.queryByTestId("notification-unread-dot"),
      ).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/notifications",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({}),
        }),
      );
    },
  );

  it("triggers live ledger refresh, custom event, and GET /api/notifications on window focus when BFF Live Sync reports changes", async () => {
    let eventsCallCount = 0;
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("/api/realtime/events")) {
          eventsCallCount += 1;
          const isFocusCheck = eventsCallCount >= 2;
          return new Response(
            JSON.stringify({
              data: {
                cursor: isFocusCheck
                  ? "2026-11-27T12:10:00.000Z"
                  : "2026-11-27T12:00:00.000Z",
                notifications: [],
                unreadCount: 0,
                ledgerUpdatedAt: isFocusCheck
                  ? "2026-11-27T12:10:00.000Z"
                  : "2026-11-27T12:00:00.000Z",
                hasChanges: isFocusCheck,
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({ data: [], meta: { unreadCount: 0 } }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      });

    render(
      <AppShell groups={GROUPS} user={USER}>
        <div>Dashboard body</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(eventsCallCount).toBe(1);
    });

    const receivedEvents: { table?: string; eventType?: string; newRow?: Record<string, unknown> | null; oldRow?: Record<string, unknown> | null }[] = [];
    const listener = (e: Event) => {
      receivedEvents.push((e as CustomEvent<{ table?: string; eventType?: string; newRow?: Record<string, unknown> | null; oldRow?: Record<string, unknown> | null }>).detail);
    };
    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, listener);

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(receivedEvents.length).toBeGreaterThanOrEqual(1);
    });
    expect(receivedEvents[0]).toMatchObject({
      table: "expenses",
      eventType: "UPDATE",
      newRow: { group_id: "grp-apt-4b" },
    });

    await waitFor(() => {
      expect(refreshMock).toHaveBeenCalled();
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/notifications",
      expect.objectContaining({ cache: "no-store" }),
    );

    window.removeEventListener(REALTIME_LEDGER_CHANGE_EVENT, listener);
  });

  it("clears stale synced notifications when GET /api/notifications returns 404", async () => {
    let eventsCallCount = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/realtime/events")) {
        eventsCallCount += 1;
        return new Response(
          JSON.stringify({
            data: {
              cursor: "2026-11-27T12:00:00.000Z",
              notifications:
                eventsCallCount === 1
                  ? [
                      {
                        id: "notif-stale-1",
                        type: "NEW_EXPENSE",
                        title: "Stale Expense",
                        description: "Alex added an expense.",
                        isRead: false,
                        unread: true,
                        timestamp: "2026-11-27T12:00:00.000Z",
                        createdAt: "2026-11-27T12:00:00.000Z",
                      },
                    ]
                  : undefined,
              ledgerUpdatedAt: "2026-11-27T12:00:00.000Z",
              hasChanges: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ error: "No notifications", code: "RECORD_NOT_FOUND" }),
        { status: 404, headers: { "Content-Type": "application/json" } },
      );
    });

    render(
      <AppShell groups={GROUPS} user={USER}>
        <div>Dashboard body</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Notifications (1 unread)" }),
      ).toBeInTheDocument();
    });
    expect(screen.getByTestId("notification-unread-dot")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Notifications" }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByTestId("notification-unread-dot"),
    ).not.toBeInTheDocument();
  });

  it("handles 404 from /api/realtime/events cleanly without logging errors or breaking subsequent sync", async () => {
    let eventsCallCount = 0;
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.startsWith("/api/realtime/events")) {
        eventsCallCount += 1;
        if (eventsCallCount === 1) {
          return new Response(
            JSON.stringify({ error: "No events", code: "RECORD_NOT_FOUND" }),
            { status: 404, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            data: {
              cursor: "2026-11-27T12:15:00.000Z",
              notifications: [
                {
                  id: "notif-after-404",
                  type: "NEW_EXPENSE",
                  title: "Recovered Notification",
                  description: "Alex added a new expense.",
                  isRead: false,
                  unread: true,
                  timestamp: "2026-11-27T12:15:00.000Z",
                  createdAt: "2026-11-27T12:15:00.000Z",
                },
              ],
              ledgerUpdatedAt: "2026-11-27T12:15:00.000Z",
              hasChanges: false,
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({
          data: [
            {
              id: "notif-after-404",
              type: "NEW_EXPENSE",
              title: "Recovered Notification",
              description: "Alex added a new expense.",
              isRead: false,
              unread: true,
              timestamp: "2026-11-27T12:15:00.000Z",
              createdAt: "2026-11-27T12:15:00.000Z",
            },
          ],
          meta: { unreadCount: 1 },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    render(
      <AppShell groups={GROUPS} user={USER}>
        <div>Dashboard body</div>
      </AppShell>,
    );

    await waitFor(() => {
      expect(eventsCallCount).toBe(1);
    });
    expect(errorSpy).not.toHaveBeenCalled();
    expect(refreshMock).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event("focus"));
    });

    await waitFor(() => {
      expect(eventsCallCount).toBe(2);
      expect(
        screen.getByRole("button", { name: "Notifications (1 unread)" }),
      ).toBeInTheDocument();
    });
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
