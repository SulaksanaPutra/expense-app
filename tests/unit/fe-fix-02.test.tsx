// @vitest-environment jsdom
import React from "react";
import { render, screen, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardExpenseDetailModal } from "@/app/(app)/dashboard/components/dashboard-expense-detail-modal";
import { closeBillingCycleApi } from "@/app/(app)/expenses/utils/expenses-actions";
import { useShellRealtime } from "@/components/shell/hooks/use-shell-realtime";
import type { ExpenseResource } from "@/dto/expenses";

const SAMPLE_EXPENSE: ExpenseResource = {
  id: "exp-1",
  groupId: "grp-1",
  createdBy: "usr-1",
  paidBy: "usr-1",
  payer: {
    id: "usr-1",
    email: "alice@example.com",
    fullName: "Alice",
    avatarUrl: null,
  },
  description: "Receipt Dinner",
  category: "Dining & Social",
  expenseDate: "2026-12-10",
  amountCents: 4500,
  currency: "USD",
  splitMethod: "EQUAL",
  splitBreakdown: [{ userId: "usr-1", shareCents: 4500 }],
  receiptUrl: "receipts/grp-1/dinner.png",
  isLocked: false,
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-10T10:00:00.000Z",
};

describe("FE-FIX-02 regression tests", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.useRealTimers();
  });

  afterEach(() => {
    cleanup();
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("renders dashboard receipt link with &format=redirect", () => {
    render(
      <DashboardExpenseDetailModal
        inspectExpense={SAMPLE_EXPENSE}
        onCloseInspect={vi.fn()}
        effectiveGroups={[
          {
            id: "grp-1",
            name: "Home",
            slug: "home",
            status: "ACTIVE",
            baseCurrency: "USD",
            splitMode: "EQUAL",
            operationalBudgetCents: null,
            billingCycleAnchorDay: 1,
            cycleResetDay: 1,
            currentUserRole: "ADMIN",
            currentUserStatus: "ACTIVE",
            members: [{ userId: "usr-1", fullName: "Alice", status: "ACTIVE" }],
          },
        ]}
        currentUserId="usr-1"
        onEditExpense={vi.fn()}
        onRequestDeleteExpense={vi.fn()}
        onAdjustExpense={vi.fn()}
        deletingExpense={null}
        isDeletingExpense={false}
        deleteExpenseError={null}
        onCloseDelete={vi.fn()}
        onConfirmDelete={vi.fn()}
      />,
    );

    const link = screen.getByRole("link", { name: "View attached receipt" });
    expect(link.getAttribute("href")).toBe(
      `/api/receipts?path=${encodeURIComponent(SAMPLE_EXPENSE.receiptUrl!)}&format=redirect`,
    );
  });

  it("does not trigger repeated query invalidations or idle polling in useShellRealtime", async () => {
    vi.useFakeTimers();
    const queryClient = new QueryClient();
    const invalidateSpy = vi.spyOn(queryClient, "invalidateQueries");
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            error: { code: "RECORD_NOT_FOUND", message: "No records found" },
          }),
          {
            status: 404,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );
    globalThis.fetch = fetchMock;

    const instances: Array<{
      url: string;
      listeners: Map<string, Array<(event: Event) => void>>;
      close: () => void;
    }> = [];
    const origEventSource = globalThis.EventSource;
    globalThis.EventSource = class MockEventSource {
      url: string;
      listeners = new Map<string, Array<(event: Event) => void>>();
      constructor(url: string) {
        this.url = url;
        instances.push(this);
      }
      addEventListener(type: string, fn: (event: Event) => void) {
        const list = this.listeners.get(type) ?? [];
        list.push(fn);
        this.listeners.set(type, list);
      }
      close() {}
    } as unknown as typeof EventSource;

    function TestHarness() {
      useShellRealtime({
        activeGroupId: "grp-1",
        isOnline: true,
        userId: "usr-1",
        onRefresh: vi.fn(),
        onNotificationsSynced: vi.fn(),
      });
      return null;
    }

    render(
      <QueryClientProvider client={queryClient}>
        <TestHarness />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });
    await act(async () => {
      vi.advanceTimersByTime(60_000);
      await Promise.resolve();
    });

    expect(instances.length).toBe(1);
    expect(instances[0]?.url).toBe("/api/realtime/events?groupId=grp-1");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(invalidateSpy).not.toHaveBeenCalled();
    globalThis.EventSource = origEventSource;
    vi.useRealTimers();
  });

  it("sends billingCycleAnchorDay in closeBillingCycleApi POST body and safely handles non-JSON via parseJsonSafe", async () => {
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(
          JSON.stringify({
            data: {
              billingCycle: {
                id: "cyc-1",
                groupId: "grp-1",
                cycleSlug: "2026-12",
                status: "CLOSED",
              },
              lockedExpenseCount: 3,
            },
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          },
        ),
    );
    globalThis.fetch = fetchMock;

    const okRes = await closeBillingCycleApi("grp-1", "2026-12", 15);
    expect(okRes.ok).toBe(true);
    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(JSON.parse(String(init?.body))).toEqual({
      groupId: "grp-1",
      cycleSlug: "2026-12",
      billingCycleAnchorDay: 15,
    });

    globalThis.fetch = vi.fn<typeof fetch>(
      async () =>
        new Response("not-json", {
          status: 500,
          headers: { "Content-Type": "text/plain" },
        }),
    );
    const errRes = await closeBillingCycleApi("grp-1", "2026-12", 15);
    expect(errRes).toEqual({
      ok: false,
      error: "Unable to close and lock this billing cycle.",
    });
  });

  it("throttles repeated focus and visibilitychange syncs within cooldown in useShellRealtime", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-24T12:00:00.000Z"));
    const queryClient = new QueryClient();
    const fetchMock = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    );
    globalThis.fetch = fetchMock;

    function TestHarness() {
      useShellRealtime({
        activeGroupId: "grp-1",
        isOnline: true,
        userId: "usr-1",
        onRefresh: vi.fn(),
        onNotificationsSynced: vi.fn(),
      });
      return null;
    }

    render(
      <QueryClientProvider client={queryClient}>
        <TestHarness />
      </QueryClientProvider>,
    );

    await act(async () => {
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(0);

    await act(async () => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    const afterFirstVisible = fetchMock.mock.calls.length;
    expect(afterFirstVisible).toBe(1);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(afterFirstVisible);

    await act(async () => {
      vi.advanceTimersByTime(15_000);
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "visible",
      });
      document.dispatchEvent(new Event("visibilitychange"));
      await Promise.resolve();
    });
    expect(fetchMock.mock.calls.length).toBe(afterFirstVisible + 1);
    vi.useRealTimers();
  });
});
