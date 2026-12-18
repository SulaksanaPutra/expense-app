// @vitest-environment jsdom
/**
 * Issue #137 — Optimistic notification read rollback on PATCH failure.
 *
 * Verifies that `useShellNotifications` rolls back optimistic `readNotificationIds`
 * updates when `PATCH /api/notifications` returns a non-OK HTTP response or rejects.
 */

import * as React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShellNotifications } from "@/components/shell/hooks/use-shell-notifications";

function NotificationsProbe() {
  const initial = React.useMemo(
    () => [
      {
        id: "notif-1",
        title: "New expense",
        description: "Alex added Dinner",
        timestamp: "Just now",
        unread: true,
      },
      {
        id: "notif-2",
        title: "Settlement confirmed",
        description: "Sam confirmed payment",
        timestamp: "5m ago",
        unread: true,
      },
    ],
    [],
  );

  const {
    unreadNotificationCount,
    markNotificationRead,
    markAllNotificationsRead,
  } = useShellNotifications(initial);

  return (
    <div>
      <output data-testid="unread-count">{unreadNotificationCount}</output>
      <button type="button" onClick={() => markNotificationRead("notif-1")}>
        Mark One
      </button>
      <button type="button" onClick={() => markAllNotificationsRead()}>
        Mark All
      </button>
    </div>
  );
}

describe("Issue #137: useShellNotifications optimistic rollback", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("rolls back markNotificationRead when PATCH /api/notifications returns HTTP 500", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "Server error" }), {
          status: 500,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<NotificationsProbe />);
    expect(screen.getByTestId("unread-count").textContent).toBe("2");

    fireEvent.click(screen.getByText("Mark One"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("unread-count").textContent).toBe("2");
    });
  });

  it("rolls back markAllNotificationsRead when PATCH /api/notifications rejects", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => {
      throw new Error("Network offline");
    });
    vi.stubGlobal("fetch", fetchMock);

    render(<NotificationsProbe />);
    expect(screen.getByTestId("unread-count").textContent).toBe("2");

    fireEvent.click(screen.getByText("Mark All"));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(screen.getByTestId("unread-count").textContent).toBe("2");
    });
    expect(consoleSpy).toHaveBeenCalled();
  });
});
