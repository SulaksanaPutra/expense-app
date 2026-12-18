"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";
import { useDashboardFxRates } from "@/components/shared/hooks/use-fx-rates";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/utils/notifications";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";
import { fetchDashboardFlatSnapshot } from "../utils/dashboard-api";

export { useIsDesktop } from "@/components/shell/hooks/use-is-desktop";
export {
  formatCycleRangePill,
  formatShortCycleLabel,
  stepCycleSlugSafe,
} from "@/app/(app)/dashboard/utils/dashboard-rollup";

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
  scopedGroups: {
    id: string;
    name: string;
    slug: string;
    status: GroupResource["status"];
    baseCurrency: string;
    splitMode: GroupResource["splitMode"];
    operationalBudgetCents: number | null;
    billingCycleAnchorDay: number;
    cycleResetDay: number;
    autoSettleOnReset?: boolean;
    currentUserRole?: GroupMemberResource["role"] | null;
    currentUserStatus?: GroupMemberResource["status"] | null;
    members: Array<{
      userId: string;
      fullName: string;
      status: GroupMemberResource["status"];
    }>;
  }[];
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

  const scopedGroupIdsKey = React.useMemo(
    () =>
      scopedGroups
        .map((g) => g.id)
        .sort()
        .join(","),
    [scopedGroups],
  );
  const scopeKey = `${activeGroupId}|${cycle}|${scopedGroupIdsKey}`;
  const [initialScopeKey] = React.useState(() => scopeKey);

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseResource[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseResource>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>(
    [],
  );
  const [snapshot, setSnapshot] = React.useState<
    | (Awaited<ReturnType<typeof fetchDashboardFlatSnapshot>> & {
        scopeKey: string;
      })
    | null
  >(null);
  const [syncErrorState, setSyncErrorState] = React.useState<{
    scopeKey: string;
    message: string | null;
  }>({ scopeKey, message: null });
  const [refreshTick, setRefreshTick] = React.useState(0);

  const initialExpensesRef = React.useRef(initialExpenses);
  const initialReminderCooldownsRef = React.useRef(initialReminderCooldowns);
  const initialExpenseIdsRef = React.useRef<Set<string>>(
    new Set(initialExpenses.map((e) => e.id)),
  );
  React.useEffect(() => {
    initialExpensesRef.current = initialExpenses;
    initialExpenseIdsRef.current = new Set(initialExpenses.map((e) => e.id));
  }, [initialExpenses]);
  React.useEffect(() => {
    initialReminderCooldownsRef.current = initialReminderCooldowns;
  }, [initialReminderCooldowns]);

  const refreshSummary = React.useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const liveFxRates = useDashboardFxRates(
    activeGroupId,
    effectiveDisplayCurrency,
    scopedGroups,
  );

  const mergedFxRates = React.useMemo<
    Record<string, number> | undefined
  >(() => {
    if (!initialFxRates && !liveFxRates) return undefined;
    return { ...(initialFxRates ?? {}), ...(liveFxRates ?? {}) };
  }, [initialFxRates, liveFxRates]);

  React.useEffect(() => {
    if (scopeKey === initialScopeKey && refreshTick === 0) {
      return;
    }
    const groupIds = scopedGroupIdsKey ? scopedGroupIdsKey.split(",") : [];
    if (groupIds.length === 0 || typeof fetch !== "function") {
      return;
    }

    const controller = new AbortController();

    void (async () => {
      try {
        const nextSnapshot = await fetchDashboardFlatSnapshot({
          groupIds,
          activeGroupId,
          cycle,
          fallbackExpenses: initialExpensesRef.current,
          fallbackReminderCooldowns: initialReminderCooldownsRef.current,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setSnapshot({ ...nextSnapshot, scopeKey });
        setSyncErrorState({ scopeKey, message: null });
      } catch (err) {
        if (controller.signal.aborted) return;
        setSyncErrorState({
          scopeKey,
          message:
            err instanceof Error
              ? err.message
              : "Unable to refresh dashboard data.",
        });
      }
    })();

    return () => {
      controller.abort();
    };
  }, [
    activeGroupId,
    cycle,
    initialScopeKey,
    refreshTick,
    scopeKey,
    scopedGroupIdsKey,
  ]);

  const hasScopedGroups = scopedGroupIdsKey.length > 0;
  const activeSnapshot =
    hasScopedGroups && snapshot && snapshot.scopeKey === scopeKey
      ? snapshot
      : null;
  const canUseInitialProps =
    hasScopedGroups && snapshot === null && scopeKey === initialScopeKey;
  const syncError =
    hasScopedGroups && syncErrorState.scopeKey === scopeKey
      ? syncErrorState.message
      : null;

  const baseExpenses = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.expenses ??
          (canUseInitialProps ? initialExpenses : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialExpenses],
  );
  const ledgerExpenses = React.useMemo(() => {
    const deletedSet = new Set(deletedExpenseIds);
    const byId = new Map<string, ExpenseResource>();
    for (const item of addedExpenses) {
      if (
        !deletedSet.has(item.id) &&
        (activeGroupId === ALL_GROUPS_VALUE || item.groupId === activeGroupId)
      ) {
        byId.set(item.id, item);
      }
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
  }, [
    activeGroupId,
    addedExpenses,
    baseExpenses,
    deletedExpenseIds,
    editedExpenses,
  ]);

  const serverBalances = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.balances ??
          (canUseInitialProps ? initialBalances : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialBalances],
  );
  const serverDebts = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.debts ?? (canUseInitialProps ? initialDebts : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialDebts],
  );
  const serverCycleSummaries = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.cycleSummaries ??
          (canUseInitialProps ? initialCycleSummaries : [])),
    [
      activeSnapshot,
      canUseInitialProps,
      hasScopedGroups,
      initialCycleSummaries,
    ],
  );
  const serverPrevCycleSummaries = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.prevCycleSummaries ??
          (canUseInitialProps ? initialPrevCycleSummaries : [])),
    [
      activeSnapshot,
      canUseInitialProps,
      hasScopedGroups,
      initialPrevCycleSummaries,
    ],
  );
  const serverSettlements = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.settlements ??
          (canUseInitialProps ? initialSettlements : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialSettlements],
  );
  const serverBillingCycles = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.billingCycles ??
          (canUseInitialProps ? initialBillingCycles : [])),
    [activeSnapshot, canUseInitialProps, hasScopedGroups, initialBillingCycles],
  );
  const serverReminderCooldowns = React.useMemo(
    () =>
      !hasScopedGroups
        ? []
        : (activeSnapshot?.reminderCooldowns ??
          (canUseInitialProps ? initialReminderCooldowns : [])),
    [
      activeSnapshot,
      canUseInitialProps,
      hasScopedGroups,
      initialReminderCooldowns,
    ],
  );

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

  const totalCycleExpensesCount = !hasScopedGroups
    ? 0
    : activeSnapshot !== null
      ? activeSnapshot.totalExpenseCount
      : canUseInitialProps
        ? (initialTotalExpenseCount ?? ledgerExpenses.length)
        : ledgerExpenses.length;

  const isLoading =
    hasScopedGroups &&
    typeof fetch === "function" &&
    snapshot?.scopeKey !== scopeKey &&
    !canUseInitialProps &&
    syncError === null;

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
      const detail = (
        event as CustomEvent<{
          table?: string;
          eventType?: string;
          newRow?: Record<string, unknown> | null;
          oldRow?: Record<string, unknown> | null;
        }>
      ).detail;
      if (!detail) return;
      if (detail.table === "expenses") {
        const expId =
          (typeof detail.newRow?.id === "string" && detail.newRow.id) ||
          (typeof detail.oldRow?.id === "string" && detail.oldRow.id) ||
          null;
        if (expId) {
          const isSoftDeleted =
            detail.eventType === "DELETE" ||
            (detail.newRow?.deleted_at !== undefined &&
              detail.newRow?.deleted_at !== null);
          if (isSoftDeleted) {
            setDeletedExpenseIds((prev) =>
              prev.includes(expId) ? prev : [...prev, expId],
            );
            setAddedExpenses((prev) =>
              prev.filter((item) => item.id !== expId),
            );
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
              setAddedExpenses((prev) =>
                prev.filter((item) => item.id !== expId),
              );
            }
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
    isLoading,
    syncError,
    refreshSummary,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
  };
}
