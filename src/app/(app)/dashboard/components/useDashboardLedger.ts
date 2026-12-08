"use client";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell";
import type {
  RealtimeLedgerChangeDetail,
  ShellGroupSummary,
} from "@/components/shell/types";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type {
  CategoryBreakdownResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  PeerBalanceResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import type { SettlementResource } from "@/dto/settlements";
import { parseCycleParam } from "@/utils/cycles";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export { useDashboardFxRates } from "@/components/shared";
export { useIsDesktop } from "@/components/shell";

export interface LedgerGroupMemberSummary {
  userId: string;
  name: string;
  status: "ACTIVE" | "FORMER_MEMBER";
}

export interface LedgerGroupSummary {
  id: string;
  name: string;
  slug: string;
  status: "ACTIVE" | "NEEDS_RATIO_UPDATE" | "ARCHIVED";
  baseCurrency: string;
  defaultSplitMode: NonNullable<ShellGroupSummary["defaultSplitMode"]>;
  operationalBudgetCents: number | null;
  billingCycleAnchorDay: number;
  cycleResetDay?: number;
  autoSettleOnReset?: boolean;
  currentUserRole?: "ADMIN" | "MEMBER" | null;
  currentUserStatus?: "ACTIVE" | "FORMER_MEMBER" | null;
  members: LedgerGroupMemberSummary[];
}

export type DashboardExpenseItem = ExpenseResource;

export interface DashboardSummaryData {
  summary: ExpensesKpiSummaryResource;
  categoryBreakdown: CategoryBreakdownResource[];
  peerBalances: PeerBalanceResource[];
  simplifiedDebts: SimplifiedDebtResource[];
  recentExpenses: ExpenseResource[];
  settlements: SettlementResource[];
  billingCycles: BillingCycleResource[];
}

export interface DashboardSummaryMeta {
  groupId: string;
  cycleSlug: string;
  totalExpenseCount: number;
}

export function getBillingCycleWindow(
  cycleSlug: string,
  anchorDay = 1,
): { startMs: number; endMs: number } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endMs = Date.UTC(year, monthIdx + 1, clampedAnchor, 0, 0, 0, 0);
  return { startMs, endMs };
}

export function getBillingCycleDateRange(
  cycleSlug: string,
  anchorDay = 1,
): { periodStart: string; periodEnd: string } {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yearStr, monthStr] = safeCycle.split("-");
  const year = Number.parseInt(yearStr, 10);
  const monthIdx = Number.parseInt(monthStr, 10) - 1;
  const clampedAnchor = Math.min(Math.max(Math.trunc(anchorDay), 1), 28);

  const startMs = Date.UTC(year, monthIdx, clampedAnchor, 0, 0, 0, 0);
  const endInclusiveMs = Date.UTC(
    year,
    monthIdx + 1,
    clampedAnchor - 1,
    0,
    0,
    0,
    0,
  );
  return {
    periodStart: new Date(startMs).toISOString().slice(0, 10),
    periodEnd: new Date(endInclusiveMs).toISOString().slice(0, 10),
  };
}

export function isBillingCycleClosedForWindow(
  groupId: string,
  cycleSlug: string,
  anchorDay: number,
  billingCycles: readonly BillingCycleResource[],
): boolean {
  const { startMs, endMs } = getBillingCycleWindow(cycleSlug, anchorDay);
  const windowStartIso = new Date(startMs).toISOString().slice(0, 10);
  const windowEndIso = new Date(endMs).toISOString().slice(0, 10);

  return billingCycles.some((bc) => {
    if (bc.groupId !== groupId || bc.status !== "CLOSED") return false;
    const bcStart = bc.periodStart.slice(0, 10);
    const bcEnd = bc.periodEnd.slice(0, 10);
    return (
      (bcStart <= windowStartIso && bcEnd >= windowStartIso) ||
      (bcStart < windowEndIso && bcEnd >= windowEndIso) ||
      (bcStart >= windowStartIso && bcStart < windowEndIso)
    );
  });
}

export function stepCycleSlugSafe(
  cycleSlug: string,
  deltaMonths: number,
): string {
  const safe = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safe.split("-");
  const d = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10) - 1 + deltaMonths,
      1,
    ),
  );
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function getUserShareCents(
  expense: Pick<ExpenseResource, "splitBreakdown">,
  userId: string,
): number {
  const entry = expense.splitBreakdown.find((item) => item.userId === userId);
  return entry ? Math.trunc(entry.shareCents) : 0;
}

export function createEmptyKpiSummary(
  displayCurrency = "USD",
  cycleSlug?: string,
): ExpensesKpiSummaryResource {
  const safeCycle = parseCycleParam(cycleSlug);
  const [yStr, mStr] = safeCycle.split("-");
  const nextMonth = new Date(
    Date.UTC(Number.parseInt(yStr, 10), Number.parseInt(mStr, 10), 1),
  );
  const nextSettlementDateIso = nextMonth.toISOString().slice(0, 10);
  const nextSettlementDateLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(nextMonth);

  return {
    totalGroupExpensesCents: 0,
    previousCycleExpensesCents: 0,
    momDeltaPercent: null,
    transactionCount: 0,
    activeMemberCount: 0,
    personalShareCents: 0,
    personalShareOfTotalPercent: 0,
    personalShareCapCents: null,
    personalCapPercent: null,
    unsettledTotalCents: 0,
    pendingItemsCount: 0,
    pendingPeerCount: 0,
    youOweCount: 0,
    youOwePeerCount: 0,
    youOweCents: 0,
    owedToYouCount: 0,
    owedToYouCents: 0,
    netSettlementCents: 0,
    operationalBudgetCents: null,
    budgetUtilizationPercent: null,
    displayCurrency,
    hasMixedCurrencies: false,
    isFxRolledUp: false,
    nextSettlementDateIso,
    nextSettlementDateLabel,
    categoryTotals: [],
  };
}

export function formatShortCycleLabel(cycleSlug: string): string {
  const [yStr, mStr] = cycleSlug.split("-");
  const year = Number.parseInt(yStr, 10);
  const monthIdx = Number.parseInt(mStr, 10) - 1;
  if (!Number.isFinite(year) || !Number.isFinite(monthIdx)) {
    return cycleSlug;
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthIdx, 1)));
}

export function formatCycleRangePill(cycleSlug: string, anchorDay = 1): string {
  const { periodStart, periodEnd } = getBillingCycleDateRange(cycleSlug, anchorDay);
  const start = new Date(`${periodStart}T00:00:00.000Z`);
  const end = new Date(`${periodEnd}T00:00:00.000Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `Cycle: ${formatShortCycleLabel(cycleSlug)}`;
  }
  const monthFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    timeZone: "UTC",
  });
  const startMonth = monthFmt.format(start);
  const endMonth = monthFmt.format(end);
  const startDay = start.getUTCDate();
  const endDay = end.getUTCDate();
  if (startMonth === endMonth) {
    return `Cycle: ${startMonth} ${startDay}-${endDay}`;
  }
  return `Cycle: ${startMonth} ${startDay}-${endMonth} ${endDay}`;
}

export function useDashboardLedgerState(params: {
  initialExpenses: ExpenseResource[];
  initialSettlements?: SettlementResource[];
  initialBillingCycles: BillingCycleResource[];
  initialSummary?: ExpensesKpiSummaryResource;
  initialSimplifiedDebts?: SimplifiedDebtResource[];
  activeGroupId: string;
  cycle: string;
  effectiveDisplayCurrency: string;
}) {
  const {
    initialExpenses,
    initialSettlements = [],
    initialBillingCycles,
    initialSummary,
    initialSimplifiedDebts,
    activeGroupId,
    cycle,
    effectiveDisplayCurrency,
  } = params;

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseResource[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseResource>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>([]);
  const [serverSummaryData, setServerSummaryData] =
    React.useState<DashboardSummaryData | null>(null);
  const [serverMeta, setServerMeta] = React.useState<DashboardSummaryMeta | null>(
    null,
  );
  const [refreshTick, setRefreshTick] = React.useState(0);

  const initialExpenseIdsRef = React.useRef<Set<string>>(
    new Set(initialExpenses.map((e) => e.id)),
  );
  React.useEffect(() => {
    initialExpenseIdsRef.current = new Set(initialExpenses.map((e) => e.id));
  }, [initialExpenses]);

  const refreshSummary = React.useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    const qs = new URLSearchParams({
      groupId: activeGroupId || ALL_GROUPS_VALUE,
      cycleSlug: cycle,
    });

    void (async () => {
      try {
        const res = await fetch(`/api/dashboard?${qs.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const payload = (await res.json().catch(() => null)) as {
          data?: DashboardSummaryData;
          meta?: DashboardSummaryMeta;
        } | null;
        if (controller.signal.aborted || !payload?.data) return;
        setServerSummaryData(payload.data);
        if (payload.meta) {
          setServerMeta(payload.meta);
        }
      } catch {
        // Keep SSR-hydrated fallback when offline or in unit tests without fetch mock
      }
    })();

    return () => {
      controller.abort();
    };
  }, [activeGroupId, cycle, refreshTick]);

  const baseExpenses = React.useMemo(() => {
    return serverSummaryData?.recentExpenses ?? initialExpenses;
  }, [initialExpenses, serverSummaryData?.recentExpenses]);

  const ledgerExpenses = React.useMemo(() => {
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseResource>();
    for (const item of addedExpenses) {
      if (!deletedSet.has(item.id)) byId.set(item.id, item);
    }
    for (const item of baseExpenses) {
      if (!deletedSet.has(item.id) && !byId.has(item.id)) {
        byId.set(item.id, item);
      }
    }
    return Array.from(byId.values())
      .map((rawItem) =>
        rawItem.id in editedExpenses ? editedExpenses[rawItem.id] : rawItem,
      )
      .sort(
        (a, b) =>
          Date.parse(b.expenseDate) - Date.parse(a.expenseDate) ||
          b.id.localeCompare(a.id),
      );
  }, [addedExpenses, baseExpenses, deletedExpenseIds, editedExpenses]);

  const serverSettlements = React.useMemo(
    () => serverSummaryData?.settlements ?? initialSettlements,
    [initialSettlements, serverSummaryData],
  );

  const serverBillingCycles = React.useMemo(
    () => serverSummaryData?.billingCycles ?? initialBillingCycles,
    [initialBillingCycles, serverSummaryData],
  );

  const kpi = React.useMemo<ExpensesKpiSummaryResource>(() => {
    if (serverSummaryData?.summary) {
      return serverSummaryData.summary;
    }
    if (initialSummary) {
      return initialSummary;
    }
    return createEmptyKpiSummary(effectiveDisplayCurrency, cycle);
  }, [cycle, effectiveDisplayCurrency, initialSummary, serverSummaryData]);

  const simplifiedDebts = React.useMemo<SimplifiedDebtResource[]>(() => {
    return serverSummaryData?.simplifiedDebts ?? initialSimplifiedDebts ?? [];
  }, [initialSimplifiedDebts, serverSummaryData]);

  const totalCycleExpensesCount =
    serverMeta?.totalExpenseCount ?? ledgerExpenses.length;

  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const custom = event as CustomEvent<ExpenseResource>;
      const created = custom.detail;
      if (!created || !created.id) return;
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === created.id) ? prev : [created, ...prev],
      );
      refreshSummary();
    };
    window.addEventListener("ledgersplit:expense-created", handleCreated);
    return () =>
      window.removeEventListener("ledgersplit:expense-created", handleCreated);
  }, [refreshSummary]);

  React.useEffect(() => {
    const handleRealtimeChange = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeLedgerChangeDetail>).detail;
      if (!detail) return;
      if (detail.table === "expenses") {
        const expId =
          (typeof detail.newRow?.id === "string" && detail.newRow.id) ||
          (typeof detail.oldRow?.id === "string" && detail.oldRow.id) ||
          null;
        if (!expId) return;
        const isSoftDeleted =
          detail.eventType === "DELETE" ||
          (detail.newRow?.deleted_at !== undefined &&
            detail.newRow?.deleted_at !== null);
        if (isSoftDeleted) {
          setDeletedExpenseIds((prev) =>
            prev.includes(expId) ? prev : [...prev, expId],
          );
          setAddedExpenses((prev) => prev.filter((item) => item.id !== expId));
          setEditedExpenses((prev) => {
            if (!(expId in prev)) return prev;
            const next = { ...prev };
            delete next[expId];
            return next;
          });
        } else if (detail.eventType === "UPDATE") {
          setEditedExpenses((prev) => {
            if (!(expId in prev)) return prev;
            const next = { ...prev };
            delete next[expId];
            return next;
          });
          if (initialExpenseIdsRef.current.has(expId)) {
            setAddedExpenses((prev) => prev.filter((item) => item.id !== expId));
          }
        }
        refreshSummary();
      } else if (
        detail.table === "settlements" ||
        detail.table === "billing_cycles"
      ) {
        refreshSummary();
      }
    };

    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, [refreshSummary]);

  return {
    ledgerExpenses,
    serverSettlements,
    serverBillingCycles,
    kpi,
    simplifiedDebts,
    totalCycleExpensesCount,
    refreshSummary,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
  };
}
