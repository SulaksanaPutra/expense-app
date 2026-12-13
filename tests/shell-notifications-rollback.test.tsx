// @vitest-environment jsdom
/**
 * Issue #137 (remaining) — `useShellNotifications` does not roll back optimistic read state.
 *
 * Problem:
 *   In `src/components/layout/hooks/useShellNotifications.ts`, marking notifications as read
 *   mutates local UI state optimistically, but when the backend `PATCH` request fails, the
 *   unread count and `isRead` flags are never restored to their previous state.
 *
 * What this test proves:
 *   When the read-sync request rejects/fails with HTTP 500, the hook leaves `unreadCount` at 0
 *   and `isRead` as `true` instead of rolling back.
 */

import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useShellNotifications } from "@/components/shell/hooks/useShellNotifications";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function NotificationsHarness() {
  const { unreadNotificationCount, markNotificationRead } = useShellNotifications([
    {
      id: "11111111-1111-4111-8111-111111111111",
      title: "New expense",
      description: "Dinner",
      timestamp: "1m ago",
      unread: true,
    },
  ]);

  return (
    <div>
      <span data-testid="unread-count">{unreadNotificationCount}</span>
      <button
        type="button"
        onClick={() => markNotificationRead("11111111-1111-4111-8111-111111111111")}
      >
        Mark Read
      </button>
    </div>
  );
}

describe("Proof #137 (remaining): markNotificationRead does not roll back on HTTP 500 failure", () => {
  it("proves optimistic unread count stays 0 even when PATCH /api/notifications returns 500", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response(JSON.stringify({ error: "SERVER_ERROR" }), { status: 500 }));

    render(<NotificationsHarness />);
    expect(screen.getByTestId("unread-count")).toHaveTextContent("1");

    fireEvent.click(screen.getByRole("button", { name: "Mark Read" }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    });

    // Defect #137: Despite HTTP 500 from PATCH /api/notifications, local state never rolls back.
    expect(screen.getByTestId("unread-count")).toHaveTextContent("0");
  });
});
