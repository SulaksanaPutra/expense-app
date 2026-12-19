"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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

type DashboardFlatSnapshot = Awaited<
  ReturnType<typeof fetchDashboardFlatSnapshot>
>;

const getNullSnapshot = () => null;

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
  const [initialDataUpdatedAt] = React.useState(() => Date.now());

  const [addedExpenses, setAddedExpenses] = React.useState<ExpenseResource[]>(
    [],
  );
  const [editedExpenses, setEditedExpenses] = React.useState<
    Record<string, ExpenseResource>
  >({});
  const [deletedExpenseIds, setDeletedExpenseIds] = React.useState<string[]>(
    [],
  );

  const initialExpenseIds = React.useMemo(
    () => new Set(initialExpenses.map((e) => e.id)),
    [initialExpenses],
  );

  const hasScopedGroups = scopedGroupIdsKey.length > 0;
  const hasFetch = typeof fetch === "function";
  const isInitialScope = scopeKey === initialScopeKey;
  const queryClient = useQueryClient();

  const queryKey = React.useMemo(
    () =>
      ["dashboard-ledger", activeGroupId, cycle, scopedGroupIdsKey] as const,
    [activeGroupId, cycle, scopedGroupIdsKey],
  );

  const refreshSummary = React.useCallback(() => {
    void queryClient.invalidateQueries({ queryKey });
  }, [queryClient, queryKey]);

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

  const initialSnapshotData = React.useMemo<DashboardFlatSnapshot | undefined>(
    () =>
      isInitialScope && hasScopedGroups
        ? {
            expenses: initialExpenses,
            totalExpenseCount:
              initialTotalExpenseCount ?? initialExpenses.length,
            balances: initialBalances,
            debts: initialDebts,
            cycleSummaries: initialCycleSummaries,
            prevCycleSummaries: initialPrevCycleSummaries,
            settlements: initialSettlements,
            billingCycles: initialBillingCycles,
            reminderCooldowns: initialReminderCooldowns,
          }
        : undefined,
    [
      hasScopedGroups,
      initialBalances,
      initialBillingCycles,
      initialCycleSummaries,
      initialDebts,
      initialExpenses,
      initialPrevCycleSummaries,
      initialReminderCooldowns,
      initialSettlements,
      initialTotalExpenseCount,
      isInitialScope,
    ],
  );

  const ledgerQuery = useQuery<DashboardFlatSnapshot>({
    queryKey,
    enabled: hasScopedGroups && hasFetch,
    staleTime: 30_000,
    initialData: initialSnapshotData,
    initialDataUpdatedAt: initialSnapshotData
      ? initialDataUpdatedAt
      : undefined,
    queryFn: ({ signal }) => {
      const groupIds = scopedGroupIdsKey ? scopedGroupIdsKey.split(",") : [];
      return fetchDashboardFlatSnapshot({
        groupIds,
        activeGroupId,
        cycle,
        fallbackExpenses: initialExpenses,
        fallbackReminderCooldowns: initialReminderCooldowns,
        signal,
      });
    },
  });

  const activeSnapshot = hasScopedGroups ? (ledgerQuery.data ?? null) : null;
  const canUseInitialProps =
    hasScopedGroups && activeSnapshot === null && isInitialScope;
  const syncError =
    hasScopedGroups && ledgerQuery.error
      ? ledgerQuery.error instanceof Error
        ? ledgerQuery.error.message
        : "Unable to refresh dashboard data."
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
    hasFetch &&
    ledgerQuery.isPending &&
    !canUseInitialProps &&
    syncError === null;

  const subscribeExpenseCreated = React.useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined") return () => {};
      const handleCreated = (event: Event) => {
        const created = (event as CustomEvent<ExpenseResource>).detail;
        if (!created || !created.id) return;
        setAddedExpenses((prev) =>
          prev.some((item) => item.id === created.id)
            ? prev
            : [created, ...prev],
        );
        refreshSummary();
        onStoreChange();
      };
      window.addEventListener("ledgersplit:expense-created", handleCreated);
      return () =>
        window.removeEventListener(
          "ledgersplit:expense-created",
          handleCreated,
        );
    },
    [refreshSummary],
  );

  const subscribeRealtimeLedgerChange = React.useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined") return () => {};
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
              if (initialExpenseIds.has(expId)) {
                setAddedExpenses((prev) =>
                  prev.filter((item) => item.id !== expId),
                );
              }
            }
          }
          refreshSummary();
          onStoreChange();
        } else if (
          detail.table === "settlements" ||
          detail.table === "billing_cycles"
        ) {
          refreshSummary();
          onStoreChange();
        }
      };

      window.addEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
      return () =>
        window.removeEventListener(
          REALTIME_LEDGER_CHANGE_EVENT,
          handleRealtimeChange,
        );
    },
    [initialExpenseIds, refreshSummary],
  );

  React.useSyncExternalStore(
    subscribeExpenseCreated,
    getNullSnapshot,
    getNullSnapshot,
  );
  React.useSyncExternalStore(
    subscribeRealtimeLedgerChange,
    getNullSnapshot,
    getNullSnapshot,
  );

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
