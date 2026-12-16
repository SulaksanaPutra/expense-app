// @vitest-environment jsdom
/**
 * Issue #128 — DashboardRecentTransactionsCard renders "Locked" for locked expenses.
 *
 * Verifies that `exp.isLocked === true` renders a "Locked" badge rather than
 * mislabeling locked expenses as "Settled", and unlocked expenses render "Pending".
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

function buildExpense(overrides: Partial<ExpenseResource> = {}): ExpenseResource {
  return {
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
    ...overrides,
  };
}

describe("Issue #128: Dashboard locked expense status badge", () => {
  it("renders Locked (not Settled) for locked expenses and Pending for unlocked expenses", () => {
    render(
      <DashboardRecentTransactionsCard
        isDesktop={true}
        recentExpenses={[
          buildExpense({ id: "exp-locked", isLocked: true }),
          buildExpense({ id: "exp-open", description: "Groceries", isLocked: false }),
        ]}
        totalCycleExpensesCount={2}
        hasAnyGroups={true}
        cycleLabel="Nov 2026"
        currentUserId="user-1"
        buildNavHref={(p) => p}
        onInspectExpense={vi.fn()}
      />,
    );

    expect(screen.getAllByText("Locked").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Pending").length).toBeGreaterThan(0);
    expect(screen.queryByText("Settled")).not.toBeInTheDocument();
  });
});
