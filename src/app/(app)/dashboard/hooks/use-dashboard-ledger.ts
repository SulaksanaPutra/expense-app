"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { useDashboardFxRates } from "@/components/shared/hooks/useFxRates";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/utils/notifications";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { fetchDashboardFlatSnapshot } from "../utils/dashboard-api";
import { computeDashboardKpiSummary } from "../utils/dashboard-rollup";

export { useDashboardFxRates } from "@/components/shared/hooks/useFxRates";
export { useIsDesktop } from "@/components/shell/hooks/useIsDesktop";
export {
  computeDashboardKpiSummary,
  createEmptyKpiSummary,
  formatCycleRangePill,
  formatShortCycleLabel,
  getBillingCycleDateRange,
  getBillingCycleWindow,
  getUserShareCents,
  isBillingCycleClosedForWindow,
  stepCycleSlugSafe,
} from "../utils/dashboard-rollup";

export function useDashboardLedgerState(params: {
  initialExpenses: ExpenseResource[];
  initialTotalExpenseCount?: number;
  initialBalances?: GroupBalanceResource[];
  initialDebts?: GroupDebtResource[];
  initialCycleSummaries?: GroupCycleSummaryResource[];
  initialPrevCycleSummaries?: GroupCycleSummaryResource[];
  initialSettlements?: SettlementResource[];
  initialBillingCycles: BillingCycleResource[];
  initialReminderCooldowns?: ReminderCooldownResource[];
  initialFxRates?: Record<string, number>;
  scopedGroups: { id: string; name: string; slug: string; status: GroupResource["status"]; baseCurrency: string; splitMode: GroupResource["splitMode"]; operationalBudgetCents: number | null; billingCycleAnchorDay: number; cycleResetDay: number; autoSettleOnReset?: boolean; currentUserRole?: GroupMemberResource["role"] | null; currentUserStatus?: GroupMemberResource["status"] | null; members: Array<{ userId: string; fullName: string; status: GroupMemberResource["status"] }> }[];
  currentUserId: string;
  personalShareCapCents?: number | null;
  activeGroupId: string;
  cycle: string;
  effectiveDisplayCurrency: string;
}) {
  const {
    initialExpenses,
    initialTotalExpenseCount,
    initialBalances = [],
    initialDebts = [],
    initialCycleSummaries = [],
    initialPrevCycleSummaries = [],
    initialSettlements = [],
    initialBillingCycles,
    initialReminderCooldowns = [],
    initialFxRates,
    scopedGroups,
    currentUserId,
    personalShareCapCents = null,
    activeGroupId,
    cycle,
    effectiveDisplayCurrency,
  } = params;

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseResource[]>([]);
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseResource>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>([]);
  const [snapshot, setSnapshot] = React.useState<Awaited<ReturnType<typeof fetchDashboardFlatSnapshot>> | null>(
    null,
  );
  const [syncError, setSyncError] = React.useState<string | null>(null);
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

  const scopedGroupIdsKey = React.useMemo(
    () =>
      scopedGroups
        .map((g) => g.id)
        .sort()
        .join(","),
    [scopedGroups],
  );

  const liveFxRates = useDashboardFxRates(
    activeGroupId,
    effectiveDisplayCurrency,
    scopedGroups,
  );

  const mergedFxRates = React.useMemo<Record<string, number> | undefined>(() => {
    if (!initialFxRates && !liveFxRates) return undefined;
    return { ...(initialFxRates ?? {}), ...(liveFxRates ?? {}) };
  }, [initialFxRates, liveFxRates]);

  React.useEffect(() => {
    const groupIds = scopedGroupIdsKey ? scopedGroupIdsKey.split(",") : [];
    if (groupIds.length === 0 || typeof fetch !== "function") return;

    const controller = new AbortController();

    void (async () => {
      try {
        const nextSnapshot = await fetchDashboardFlatSnapshot({
          groupIds,
          activeGroupId,
          cycle,
          fallbackExpenses: initialExpenses,
          fallbackReminderCooldowns: initialReminderCooldowns,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setSnapshot(nextSnapshot);
        setSyncError(null);
      } catch (err) {
        if (controller.signal.aborted) return;
        setSyncError(
          err instanceof Error ? err.message : "Unable to refresh dashboard data.",
        );
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    activeGroupId,
    cycle,
    initialExpenses,
    initialReminderCooldowns,
    refreshTick,
    scopedGroupIdsKey,
  ]);

  const baseExpenses = snapshot?.expenses ?? initialExpenses;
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

  const serverBalances = snapshot?.balances ?? initialBalances;
  const serverDebts = snapshot?.debts ?? initialDebts;
  const serverCycleSummaries = snapshot?.cycleSummaries ?? initialCycleSummaries;
  const serverPrevCycleSummaries =
    snapshot?.prevCycleSummaries ?? initialPrevCycleSummaries;
  const serverSettlements = snapshot?.settlements ?? initialSettlements;
  const serverBillingCycles = snapshot?.billingCycles ?? initialBillingCycles;
  const serverReminderCooldowns =
    snapshot?.reminderCooldowns ?? initialReminderCooldowns;

  const kpi = React.useMemo(
    () =>
      computeDashboardKpiSummary({
        scopedGroups,
        balances: serverBalances,
        debts: serverDebts,
        cycleSummaries: serverCycleSummaries,
        prevCycleSummaries: serverPrevCycleSummaries,
        currentUserId,
        activeGroupId,
        cycleSlug: cycle,
        effectiveDisplayCurrency,
        personalShareCapCents,
        fxRatesToTarget: mergedFxRates,
      }),
    [
      activeGroupId,
      currentUserId,
      cycle,
      effectiveDisplayCurrency,
      mergedFxRates,
      personalShareCapCents,
      scopedGroups,
      serverBalances,
      serverCycleSummaries,
      serverDebts,
      serverPrevCycleSummaries,
    ],
  );

  const totalCycleExpensesCount =
    snapshot?.totalExpenseCount ??
    initialTotalExpenseCount ??
    ledgerExpenses.length;

  React.useEffect(() => {
    const handleCreated = (event: Event) => {
      const created = (event as CustomEvent<ExpenseResource>).detail;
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
      const detail = (event as CustomEvent<{ table?: string; eventType?: string; newRow?: Record<string, unknown> | null; oldRow?: Record<string, unknown> | null }>).detail;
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
    serverReminderCooldowns,
    kpi,
    groupDebts: serverDebts,
    totalCycleExpensesCount,
    syncError,
    refreshSummary,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
  };
}
