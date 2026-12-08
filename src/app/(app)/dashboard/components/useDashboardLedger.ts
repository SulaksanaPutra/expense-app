"use client";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell";
import type { RealtimeLedgerChangeDetail } from "@/components/shell/types";
import type {
  BillingCycleResource,
  CategoryBreakdownResource,
  ExpenseResource,
  ExpensesKpiSummaryResource,
  PeerBalanceResource,
  SettlementResource,
  SimplifiedDebtResource,
} from "@/dto/expenses";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import {
  billingCycleResourceToRecord,
  createEmptyKpiSummary,
  expenseResourceToLedgerRecord,
  getBillingCycleDateRange,
  settlementResourceToRecord,
  simplifiedDebtResourceToEdge,
  toLedgerRecord,
  type DashboardExpenseItem,
  type ExpenseBillingCycleRecord,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
  type SimplifiedDebtEdge,
} from "@/utils/expense-ledger";

export {
  billingCycleResourceToRecord,
  createEmptyKpiSummary,
  expenseResourceToLedgerRecord,
  settlementResourceToRecord,
  simplifiedDebtResourceToEdge,
  toLedgerRecord,
  type DashboardExpenseItem,
};
export { useDashboardFxRates } from "@/components/shared";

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
  initialExpenses: Array<DashboardExpenseItem | ExpenseLedgerRecord | ExpenseResource>;
  initialSettlements?: ExpenseSettlementRecord[];
  initialBillingCycles: ExpenseBillingCycleRecord[];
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

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseLedgerRecord[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseLedgerRecord>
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
      group: activeGroupId || ALL_GROUPS_VALUE,
      cycle,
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
    const source = serverSummaryData?.recentExpenses ?? initialExpenses;
    return source.map((item) => toLedgerRecord(item));
  }, [initialExpenses, serverSummaryData?.recentExpenses]);

  const ledgerExpenses = React.useMemo(() => {
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseLedgerRecord>();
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
    () =>
      serverSummaryData?.settlements
        ? serverSummaryData.settlements.map(settlementResourceToRecord)
        : initialSettlements,
    [initialSettlements, serverSummaryData],
  );

  const serverBillingCycles = React.useMemo(
    () =>
      serverSummaryData?.billingCycles
        ? serverSummaryData.billingCycles.map(billingCycleResourceToRecord)
        : initialBillingCycles,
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

  const simplifiedDebts = React.useMemo<SimplifiedDebtEdge[]>(() => {
    const source =
      serverSummaryData?.simplifiedDebts ?? initialSimplifiedDebts ?? [];
    return source.map(simplifiedDebtResourceToEdge);
  }, [initialSimplifiedDebts, serverSummaryData]);

  const totalCycleExpensesCount =
    serverMeta?.totalExpenseCount ?? ledgerExpenses.length;

  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const custom = event as CustomEvent<ExpenseResource>;
      const created = custom.detail;
      if (!created || !created.id) return;
      const newRecord = toLedgerRecord(created);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id)
          ? prev
          : [newRecord, ...prev],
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

export { useIsDesktop } from "@/components/shell";
