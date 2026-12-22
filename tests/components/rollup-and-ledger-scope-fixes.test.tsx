// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { emptyCollectionResponse } from "../helpers/mock-api-response";
import { renderWithQuery as render } from "../helpers/query-wrapper";
import { useDashboardLedgerState } from "@/app/(app)/dashboard/hooks/use-dashboard-ledger";
import { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";
import { computeExpensesKpiSummary } from "@/app/(app)/expenses/utils/expenses-rollup";
import { useFxRate } from "@/components/shared/hooks/use-fx-rates";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import { GROUP_STATUS, MEMBER_STATUS, SPLIT_MODE } from "@/types";
import { resolveGroupCycleAnchorDay } from "@/utils/cycles";

const GROUP_A_ID = "11111111-1111-4111-8111-111111111111";
const GROUP_B_ID = "22222222-2222-4222-8222-222222222222";

function makeGroup(
  id: string,
  baseCurrency: string,
  overrides: Partial<{
    cycleResetDay: number;
    billingCycleAnchorDay: number;
  }> = {},
) {
  return {
    id,
    name: `Group ${id.slice(0, 4)}`,
    slug: `group-${id.slice(0, 4)}`,
    status: GROUP_STATUS.ACTIVE,
    baseCurrency,
    splitMode: SPLIT_MODE.EQUAL,
    operationalBudgetCents: null,
    billingCycleAnchorDay: overrides.billingCycleAnchorDay ?? 1,
    cycleResetDay: overrides.cycleResetDay ?? 1,
    members: [
      {
        userId: "user-1",
        fullName: "Alex",
        avatarUrl: null,
        status: MEMBER_STATUS.ACTIVE,
      },
    ],
  };
}

function makeSummary(
  groupId: string,
  currency: string,
  totalExpensesCents: number,
  cycleSlug = "2026-12",
): GroupCycleSummaryResource {
  return {
    id: `sum-${groupId}-${currency}-${cycleSlug}`,
    groupId,
    billingCycleId: null,
    cycleSlug,
    currency,
    totalExpensesCents,
    totalSettledCents: 0,
    transactionCount: 1,
    categoryTotals: [
      {
        category: "Travel",
        amountCents: totalExpensesCents,
        transactionCount: 1,
      },
    ],
    memberTotals: [
      {
        userId: "user-1",
        paidCents: totalExpensesCents,
        shareCents: Math.trunc(totalExpensesCents / 2),
      },
    ],
    updatedAt: "2026-12-10T00:00:00Z",
  };
}

function makeBalance(
  groupId: string,
  currency: string,
  balanceCents: number,
): GroupBalanceResource {
  return {
    groupId,
    userId: "user-1",
    user: {
      id: "user-1",
      fullName: "Alex",
      email: "alex@example.com",
      avatarUrl: null,
    },
    currency,
    balanceCents,
    unsettledExpenseCount: 1,
    updatedAt: "2026-12-10T00:00:00Z",
  };
}

function DashboardLedgerProbe({
  activeGroupId,
  scopedGroups,
  initialCycleSummaries,
  initialBalances,
}: {
  activeGroupId: string;
  scopedGroups: ReturnType<typeof makeGroup>[];
  initialCycleSummaries: GroupCycleSummaryResource[];
  initialBalances: GroupBalanceResource[];
}) {
  const { kpi, isLoading } = useDashboardLedgerState({
    initialExpenses: [],
    initialBalances,
    initialDebts: [],
    initialCycleSummaries,
    initialPrevCycleSummaries: [],
    initialSettlements: [],
    initialBillingCycles: [],
    scopedGroups,
    currentUserId: "user-1",
    activeGroupId,
    cycle: "2026-12",
    effectiveDisplayCurrency: "USD",
  });

  return (
    <div>
      <span data-testid="total-spend">{kpi.totalGroupExpensesCents}</span>
      <span data-testid="net-settlement">{kpi.netSettlementCents}</span>
      <span data-testid="loading">{String(isLoading)}</span>
    </div>
  );
}

function FxSourceProbe() {
  const { rate, source, isFallback, isLoading } = useFxRate({
    fromCurrency: "EUR",
    toCurrency: "USD",
  });
  return (
    <div>
      <span data-testid="fx-rate">{String(rate)}</span>
      <span data-testid="fx-source">{source}</span>
      <span data-testid="fx-fallback">{String(isFallback)}</span>
      <span data-testid="fx-loading">{String(isLoading)}</span>
    </div>
  );
}

describe("Worker 4B rollup & ledger scope regressions", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("converts foreign-currency rows in single-group mode for dashboard and expenses rollups", () => {
    const usdGroup = makeGroup(GROUP_A_ID, "USD");
    const params = {
      scopedGroups: [usdGroup],
      balances: [makeBalance(GROUP_A_ID, "EUR", 2_000)],
      debts: [],
      cycleSummaries: [makeSummary(GROUP_A_ID, "EUR", 10_000)],
      prevCycleSummaries: [makeSummary(GROUP_A_ID, "EUR", 5_000, "2026-11")],
      currentUserId: "user-1",
      activeGroupId: GROUP_A_ID,
      cycleSlug: "2026-12",
      effectiveDisplayCurrency: "USD",
      fxRatesToTarget: { EUR: 1.2 },
    };

    const dash = computeDashboardKpiSummary(params);
    const exp = computeExpensesKpiSummary(params);

    expect(dash.totalGroupExpensesCents).toBe(12_000);
    expect(dash.previousCycleExpensesCents).toBe(6_000);
    expect(dash.personalShareCents).toBe(6_000);
    expect(dash.netSettlementCents).toBe(2_400);
    expect(dash.categoryTotals).toEqual([
      { category: "Travel", amountCents: 12_000, transactionCount: 1 },
    ]);

    expect(exp.totalGroupExpensesCents).toBe(12_000);
    expect(exp.previousCycleExpensesCents).toBe(6_000);
    expect(exp.personalShareCents).toBe(6_000);
    expect(exp.netSettlementCents).toBe(2_400);
  });

  it("resolves billing cycle anchor day consistently with cycleResetDay precedence and clamping", () => {
    expect(
      resolveGroupCycleAnchorDay({
        cycleResetDay: 15,
        billingCycleAnchorDay: 5,
      }),
    ).toBe(15);
    expect(resolveGroupCycleAnchorDay({ billingCycleAnchorDay: 10 })).toBe(10);
    expect(resolveGroupCycleAnchorDay({ cycleResetDay: 31 })).toBe(28);
    expect(resolveGroupCycleAnchorDay({ cycleResetDay: 0 })).toBe(1);
    expect(resolveGroupCycleAnchorDay(undefined)).toBe(1);
  });

  it("does not flash stale placeholderData KPIs when switching activeGroupId in useDashboardLedgerState", async () => {
    const groupA = makeGroup(GROUP_A_ID, "USD");
    const groupB = makeGroup(GROUP_B_ID, "USD");

    let resolveGroupBSummary!: (res: Response) => void;
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (
        url.includes(`/api/groups/${GROUP_B_ID}/cycle-summaries`) &&
        url.includes("cycleSlug=2026-12")
      ) {
        return new Promise<Response>((resolve) => {
          resolveGroupBSummary = resolve;
        });
      }
      if (url.includes(`/api/groups/${GROUP_B_ID}/balances`)) {
        return new Response(
          JSON.stringify({ data: [makeBalance(GROUP_B_ID, "USD", 7_700)] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return emptyCollectionResponse();
    });
    vi.stubGlobal("fetch", fetchMock);

    const { rerender } = render(
      <DashboardLedgerProbe
        activeGroupId={GROUP_A_ID}
        scopedGroups={[groupA]}
        initialCycleSummaries={[makeSummary(GROUP_A_ID, "USD", 50_000)]}
        initialBalances={[makeBalance(GROUP_A_ID, "USD", -12_000)]}
      />,
    );

    expect(screen.getByTestId("total-spend")).toHaveTextContent("50000");
    expect(screen.getByTestId("net-settlement")).toHaveTextContent("-12000");

    // Switch to Group B while its metrics query is still in flight
    rerender(
      <DashboardLedgerProbe
        activeGroupId={GROUP_B_ID}
        scopedGroups={[groupB]}
        initialCycleSummaries={[makeSummary(GROUP_A_ID, "USD", 50_000)]}
        initialBalances={[makeBalance(GROUP_A_ID, "USD", -12_000)]}
      />,
    );

    // Prior Group A KPIs must NOT leak through placeholderData
    expect(screen.getByTestId("total-spend")).toHaveTextContent("0");
    expect(screen.getByTestId("net-settlement")).toHaveTextContent("0");
    expect(screen.getByTestId("loading")).toHaveTextContent("true");

    await waitFor(() => {
      expect(typeof resolveGroupBSummary).toBe("function");
    });

    resolveGroupBSummary(
      new Response(
        JSON.stringify({ data: [makeSummary(GROUP_B_ID, "USD", 9_900)] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    await waitFor(() => {
      expect(screen.getByTestId("total-spend")).toHaveTextContent("9900");
    });
    expect(screen.getByTestId("net-settlement")).toHaveTextContent("7700");
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
  });

  it("reports source and isFallback accurately from useFxRate", async () => {
    const fetchMock = vi.fn<() => Promise<Response>>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          data: {
            from: "EUR",
            to: "USD",
            rate: 1.15,
            source: "API",
            isFallback: false,
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    render(<FxSourceProbe />);

    await waitFor(() => {
      expect(screen.getByTestId("fx-loading")).toHaveTextContent("false");
    });
    expect(screen.getByTestId("fx-rate")).toHaveTextContent("1.15");
    expect(screen.getByTestId("fx-source")).toHaveTextContent("live");
    expect(screen.getByTestId("fx-fallback")).toHaveTextContent("false");
  });

  it("filters addedExpenses by both activeGroupId and cycle and resets optimistic state on scopeKey change", async () => {
    const groupA = makeGroup(GROUP_A_ID, "USD");
    const groupB = makeGroup(GROUP_B_ID, "USD");
    const fetchMock = vi.fn(async () => emptyCollectionResponse());
    vi.stubGlobal("fetch", fetchMock);

    const makeExp = (
      id: string,
      groupId: string,
      expenseDate: string,
      description: string,
    ) => ({
      id,
      groupId,
      createdBy: "user-1",
      paidBy: "user-1",
      payer: {
        id: "user-1",
        fullName: "Alex",
        email: "alex@example.com",
        avatarUrl: null,
      },
      description,
      category: "Food",
      expenseDate,
      amountCents: 1_500,
      currency: "USD",
      splitMethod: SPLIT_MODE.EQUAL,
      splitBreakdown: [{ userId: "user-1", shareCents: 1_500 }],
      receiptUrl: null,
      isLocked: false,
      createdAt: "2026-12-10T00:00:00Z",
      updatedAt: "2026-12-10T00:00:00Z",
    });

    const baseExp = makeExp("exp-base", GROUP_A_ID, "2026-12-05", "Base");
    const inCycleExp = makeExp("exp-in", GROUP_A_ID, "2026-12-10", "InCycle");
    const wrongCycleExp = makeExp(
      "exp-old",
      GROUP_A_ID,
      "2026-11-10",
      "WrongCycle",
    );
    const wrongGroupExp = makeExp(
      "exp-grp-b",
      GROUP_B_ID,
      "2026-12-10",
      "WrongGroup",
    );

    function OptimisticProbe({
      activeGroupId,
      cycle,
      scopedGroups,
      initialExpenses,
    }: {
      activeGroupId: string;
      cycle: string;
      scopedGroups: ReturnType<typeof makeGroup>[];
      initialExpenses: ReturnType<typeof makeExp>[];
    }) {
      const ledger = useDashboardLedgerState({
        initialExpenses,
        initialBillingCycles: [],
        scopedGroups,
        currentUserId: "user-1",
        activeGroupId,
        cycle,
        effectiveDisplayCurrency: "USD",
      });

      return (
        <div>
          <span data-testid="ledger-ids">
            {ledger.ledgerExpenses
              .map((e) => `${e.id}:${e.description}`)
              .join(",")}
          </span>
          <button
            type="button"
            data-testid="add-btn"
            onClick={() =>
              ledger.setAddedExpenses([
                inCycleExp,
                wrongCycleExp,
                wrongGroupExp,
              ])
            }
          >
            Add
          </button>
          <button
            type="button"
            data-testid="edit-btn"
            onClick={() =>
              ledger.setEditedExpenses({
                [baseExp.id]: { ...baseExp, description: "EditedBase" },
              })
            }
          >
            Edit
          </button>
          <button
            type="button"
            data-testid="delete-btn"
            onClick={() => ledger.setDeletedExpenseIds([baseExp.id])}
          >
            Delete
          </button>
        </div>
      );
    }

    const { rerender } = render(
      <OptimisticProbe
        activeGroupId={GROUP_A_ID}
        cycle="2026-12"
        scopedGroups={[groupA, groupB]}
        initialExpenses={[baseExp]}
      />,
    );

    screen.getByTestId("add-btn").click();
    await waitFor(() => {
      expect(screen.getByTestId("ledger-ids")).toHaveTextContent(
        "exp-in:InCycle,exp-base:Base",
      );
    });
    expect(screen.getByTestId("ledger-ids")).not.toHaveTextContent("exp-old");
    expect(screen.getByTestId("ledger-ids")).not.toHaveTextContent("exp-grp-b");

    screen.getByTestId("edit-btn").click();
    await waitFor(() => {
      expect(screen.getByTestId("ledger-ids")).toHaveTextContent(
        "exp-base:EditedBase",
      );
    });

    screen.getByTestId("delete-btn").click();
    await waitFor(() => {
      expect(screen.getByTestId("ledger-ids")).not.toHaveTextContent(
        "exp-base",
      );
    });

    // Switch cycle -> all optimistic overlays reset immediately
    rerender(
      <OptimisticProbe
        activeGroupId={GROUP_A_ID}
        cycle="2026-11"
        scopedGroups={[groupA, groupB]}
        initialExpenses={[baseExp]}
      />,
    );

    expect(screen.getByTestId("ledger-ids")).toHaveTextContent("");

    // Switch back to original scope -> previously mutated optimistic state is cleared
    rerender(
      <OptimisticProbe
        activeGroupId={GROUP_A_ID}
        cycle="2026-12"
        scopedGroups={[groupA, groupB]}
        initialExpenses={[baseExp]}
      />,
    );

    expect(screen.getByTestId("ledger-ids")).not.toHaveTextContent("exp-in");
    expect(screen.getByTestId("ledger-ids")).not.toHaveTextContent(
      "EditedBase",
    );
  });
});
