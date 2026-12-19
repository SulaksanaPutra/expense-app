// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderWithQuery as render } from "../helpers/query-wrapper";

const mockPush = vi.hoisted(() => vi.fn());
const mockSetSearchOpen = vi.hoisted(() => vi.fn());
const mockBuildNavHref = vi.hoisted(() =>
  vi.fn(
    (pathname: string, extra?: Record<string, string | null | undefined>) => {
      const params = new URLSearchParams();
      if (extra) {
        for (const [k, v] of Object.entries(extra)) {
          if (v) params.set(k, v);
        }
      }
      const qs = params.toString();
      return qs ? `${pathname}?${qs}` : pathname;
    },
  ),
);

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mockPush,
  }),
}));

vi.mock("@/components/shell/active-group-context", () => ({
  useActiveGroup: () => ({
    groups: [
      {
        id: "11111111-1111-4111-8111-111111111111",
        name: "Apartment 4B",
        slug: "apartment-4b",
        status: "ACTIVE",
        groupType: "RESIDENTIAL",
        baseCurrency: "USD",
        activeSplitCount: 3,
      },
    ],
    searchOpen: true,
    setSearchOpen: mockSetSearchOpen,
    buildNavHref: mockBuildNavHref,
  }),
}));

import { GlobalSearchDialog } from "@/components/shell/global-search-dialog";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("GlobalSearchDialog", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
  });

  it("queries /api/groups?q=... and /api/expenses?searchQuery=... in parallel and computes cycleSlug client-side", async () => {
    const requestedUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      requestedUrls.push(url);
      if (url.startsWith("/api/groups")) {
        return jsonResponse({
          data: [
            {
              id: "11111111-1111-4111-8111-111111111111",
              name: "Apartment 4B",
              slug: "apartment-4b",
              groupType: "RESIDENTIAL",
              category: "HOME",
              status: "ACTIVE",
              baseCurrency: "USD",
              splitMode: "EQUAL",
              operationalBudgetCents: null,
              billingCycleAnchorDay: 15,
              cycleResetDay: 15,
              tripAutoArchiveEnabled: false,
              tripAutoArchiveDays: 30,
              residentialLeasePromptEnabled: false,
              zeroBalanceSince: null,
              leasePromptSnoozedUntil: null,
              archivedAt: null,
              archivedBy: null,
              inviteToken: "tok",
              inviteTokenVersion: 1,
              createdBy: "22222222-2222-4222-8222-222222222222",
              currentUserRole: "ADMIN",
              createdAt: "2026-01-01T00:00:00.000Z",
              updatedAt: "2026-01-01T00:00:00.000Z",
            },
          ],
          meta: { totalCount: 1 },
        });
      }
      if (url.startsWith("/api/expenses")) {
        return jsonResponse({
          data: [
            {
              id: "44444444-4444-4444-8444-444444444444",
              groupId: "11111111-1111-4111-8111-111111111111",
              groupName: "Apartment 4B",
              groupBaseCurrency: "USD",
              createdBy: "22222222-2222-4222-8222-222222222222",
              paidBy: "22222222-2222-4222-8222-222222222222",
              payer: {
                id: "22222222-2222-4222-8222-222222222222",
                fullName: "Alex",
                email: "alex@example.com",
              },
              description: "Apartment Internet",
              category: "Utilities",
              expenseDate: "2026-11-10",
              amountCents: 8450,
              currency: "USD",
              splitMethod: "EQUAL",
              splitBreakdown: [],
              receiptUrl: null,
              isLocked: false,
              createdAt: "2026-11-10T00:00:00.000Z",
              updatedAt: "2026-11-10T00:00:00.000Z",
            },
          ],
          meta: { totalCount: 1 },
        });
      }
      return jsonResponse({ error: "Not found", code: "NOT_FOUND" }, 404);
    }) as typeof fetch;

    render(<GlobalSearchDialog />);

    const input = screen.getByLabelText(
      "Search expenses, merchants, or split groups",
    );
    fireEvent.change(input, { target: { value: "Apartment" } });

    await waitFor(() => {
      expect(screen.getByText("Apartment Internet")).toBeTruthy();
    });

    expect(requestedUrls).toContain("/api/groups?q=Apartment&pageSize=6");
    expect(requestedUrls).toContain(
      "/api/expenses?searchQuery=Apartment&pageSize=8",
    );
    expect(requestedUrls.some((u) => u.startsWith("/api/search"))).toBe(false);

    fireEvent.click(
      screen.getByLabelText("View expense Apartment Internet in Apartment 4B"),
    );

    expect(mockPush).toHaveBeenCalledWith(
      "/expenses?group=11111111-1111-4111-8111-111111111111&cycle=2026-10&q=Apartment+Internet",
    );
  });

  it("handles 404 RECORD_NOT_FOUND for empty collections without showing an error banner", async () => {
    globalThis.fetch = vi.fn(async () =>
      jsonResponse(
        { error: "Record not found", code: "RECORD_NOT_FOUND" },
        404,
      ),
    ) as typeof fetch;

    render(<GlobalSearchDialog />);

    const input = screen.getByLabelText(
      "Search expenses, merchants, or split groups",
    );
    fireEvent.change(input, { target: { value: "NoMatch" } });

    await waitFor(() => {
      expect(
        screen.getByText("No matching expense records found."),
      ).toBeTruthy();
    });

    expect(screen.getByText("No matching groups found.")).toBeTruthy();
    expect(
      screen.queryByText(
        "Unable to search expenses right now. Please try again.",
      ),
    ).toBeNull();
  });

  it("shows error banner when search API fails", async () => {
    const consoleErrorSpy = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    globalThis.fetch = vi.fn(async () =>
      jsonResponse({ error: "Internal error", code: "INTERNAL_ERROR" }, 500),
    ) as typeof fetch;

    render(<GlobalSearchDialog />);

    const input = screen.getByLabelText(
      "Search expenses, merchants, or split groups",
    );
    fireEvent.change(input, { target: { value: "Fiber" } });

    await waitFor(() => {
      expect(
        screen.getByText(
          "Unable to search expenses right now. Please try again.",
        ),
      ).toBeTruthy();
    });

    consoleErrorSpy.mockRestore();
  });
});
