// @vitest-environment jsdom
/**
 * Issue #128 — DashboardRecentTransactionsCard mislabels locked expenses as "Settled".
 *
 * Problem:
 *   In `src/app/(app)/dashboard/components/dashboard-recent-transactions-card.tsx`,
 *   any expense with `exp.isLocked === true` is rendered with a "Settled" badge instead
 *   of "Locked", regardless of whether the user's balance on that expense is actually settled.
 *
 * What this test proves:
 *   Rendering a locked expense (`isLocked: true`) displays "Settled" and never displays "Locked".
 */

import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ExpenseResource } from "@/dto/expenses";
import { SPLIT_METHOD } from "@/types";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import { DashboardRecentTransactionsCard } from "@/app/(app)/dashboard/components/dashboard-recent-transactions-card";

afterEach(() => {
  cleanup();
});

describe("Proof #128: Dashboard marks locked expenses as Settled instead of Locked", () => {
  it("proves DashboardRecentTransactionsCard renders Settled solely from exp.isLocked", () => {
    const lockedExpense: ExpenseResource = {
      id: "22222222-2222-4222-8222-222222222222",
      groupId: "11111111-1111-4111-8111-111111111111",
      groupName: "QA Apt 4B Shared",
      groupBaseCurrency: "USD",
      createdBy: "user-1",
      paidBy: "user-2",
      payer: {
        id: "user-2",
        fullName: "Alex Peer",
        email: "alex@example.com",
        avatarUrl: null,
      },
      description: "Airport Uber Ride",
      category: "Travel",
      expenseDate: "2026-11-15T10:00:00Z",
      amountCents: 14400,
      currency: "USD",
      splitMethod: SPLIT_METHOD.EQUAL,
      splitBreakdown: [
        { userId: "user-1", shareCents: 7200 },
        { userId: "user-2", shareCents: 7200 },
      ],
      receiptUrl: null,
      isLocked: true,
      createdAt: "2026-11-15T10:00:00Z",
      updatedAt: "2026-11-15T10:00:00Z",
    };

    render(
      <DashboardRecentTransactionsCard
        isDesktop={true}
        recentExpenses={[lockedExpense]}
        totalCycleExpensesCount={1}
        hasAnyGroups={true}
        cycleLabel="Nov 2026"
        currentUserId="user-1"
        buildNavHref={(p) => p}
        onInspectExpense={vi.fn()}
      />,
    );

    // Defect #128: Dashboard renders "Settled" purely because isLocked=true,
    // without rendering "Locked" or checking whether the user's balance is settled.
    expect(screen.getAllByText("Settled").length).toBeGreaterThan(0);
    expect(screen.queryByText(/locked/i)).not.toBeInTheDocument();
  });
});
