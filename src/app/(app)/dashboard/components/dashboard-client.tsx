"use client";

import * as React from "react";
import { getSettlementDebtKey } from "@/components/shared/RecordSettlementModal";
import { useActiveGroup } from "@/components/shell/ActiveGroupContext";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";
import { DashboardCategoryBreakdownCard } from "./dashboard-category-breakdown-card";
import {
  DashboardHeaderSection,
  DashboardMobileActionBar,
} from "./dashboard-header-section";
import { DashboardKpiRow } from "./dashboard-kpi-row";
import { DashboardMobileInsightsCard } from "./dashboard-mobile-insights-card";
import { DashboardModals } from "./dashboard-modals";
import { DashboardPeerBalancesCard } from "./dashboard-peer-balances-card";
import { DashboardRecentTransactionsCard } from "./dashboard-recent-transactions-card";
import { useDashboardActions } from "../hooks/use-dashboard-actions";
import {
  resolveLedgerGroups,
  useDashboardDerivedState,
} from "../hooks/use-dashboard-derived-state";
import {
  formatCycleRangePill,
  formatShortCycleLabel,
  stepCycleSlugSafe,
  useDashboardLedgerState,
  useIsDesktop,
} from "../hooks/use-dashboard-ledger";


export interface DashboardClientProps {
  initialExpenses: ExpenseResource[];
  initialTotalExpenseCount?: number;
  currentUserId: string;
  userBaseCurrency?: string;
  personalShareCapCents?: number | null;
  initialGroups?: Array<{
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
  }>;
  initialBalances?: GroupBalanceResource[];
  initialDebts?: GroupDebtResource[];
  initialCycleSummaries?: GroupCycleSummaryResource[];
  initialPrevCycleSummaries?: GroupCycleSummaryResource[];
  initialSettlements?: SettlementResource[];
  initialBillingCycles?: BillingCycleResource[];
  initialReminderCooldowns?: ReminderCooldownResource[];
  initialFxRates?: Record<string, number>;
  loadError?: string | null;
}

export function DashboardClient({
  initialExpenses,
  initialTotalExpenseCount,
  currentUserId,
  userBaseCurrency = "USD",
  personalShareCapCents = null,
  initialGroups = [],
  initialBalances = [],
  initialDebts = [],
  initialCycleSummaries = [],
  initialPrevCycleSummaries = [],
  initialSettlements = [],
  initialBillingCycles = [],
  initialReminderCooldowns = [],
  initialFxRates,
  loadError = null,
}: DashboardClientProps) {
  const isDesktop = useIsDesktop();
  const {
    groups: shellGroups,
    activeGroupId,
    activeGroup,
    cycle,
    user: shellUser,
    updateReceiptStorageUsedBytes,
    buildNavHref,
  } = useActiveGroup();

  const [addedSettlements, setAddedSettlements] = React.useState<
    SettlementResource[]
  >([]);
  const [confirmedSettlementIds, setConfirmedSettlementIds] = React.useState<
    Set<string>
  >(() => new Set());
  const [dismissedSettlementIds, setDismissedSettlementIds] = React.useState<
    Set<string>
  >(() => new Set());
  const [settlementModalOpen, setSettlementModalOpen] = React.useState(false);
  const [selectedDebtKey, setSelectedDebtKey] = React.useState<string | null>(
    null,
  );
  const [inspectExpense, setInspectExpense] =
    React.useState<ExpenseResource | null>(null);
  const [editingExpense, setEditingExpense] =
    React.useState<ExpenseResource | null>(null);
  const [adjustingExpense, setAdjustingExpense] =
    React.useState<ExpenseResource | null>(null);

  const effectiveGroups = React.useMemo(
    () => resolveLedgerGroups(initialGroups, shellGroups),
    [initialGroups, shellGroups],
  );

  const scopedGroupsForFetch = React.useMemo(
    () =>
      activeGroupId === ALL_GROUPS_VALUE
        ? effectiveGroups
        : effectiveGroups.filter((g) => g.id === activeGroupId),
    [activeGroupId, effectiveGroups],
  );

  const effectiveDisplayCurrency = (
    shellUser?.displayCurrency ??
    userBaseCurrency ??
    "USD"
  )
    .trim()
    .toUpperCase();

  const ledger = useDashboardLedgerState({
    initialExpenses,
    initialTotalExpenseCount,
    initialBalances,
    initialDebts,
    initialCycleSummaries,
    initialPrevCycleSummaries,
    initialSettlements,
    initialBillingCycles,
    initialReminderCooldowns,
    initialFxRates,
    scopedGroups: scopedGroupsForFetch,
    currentUserId,
    personalShareCapCents:
      shellUser?.personalShareCapCents ?? personalShareCapCents,
    activeGroupId,
    cycle,
    effectiveDisplayCurrency,
  });

  const derived = useDashboardDerivedState({
    effectiveGroups,
    shellGroups,
    activeGroupId,
    currentUserId,
    cycle,
    ledgerExpenses: ledger.ledgerExpenses,
    groupDebts: ledger.groupDebts,
    serverSettlements: ledger.serverSettlements,
    addedSettlements,
    confirmedSettlementIds,
    dismissedSettlementIds,
    serverBillingCycles: ledger.serverBillingCycles,
  });

  const actions = useDashboardActions({
    activeGroup,
    activeGroupId,
    cycle,
    refreshSummary: ledger.refreshSummary,
    setAddedExpenses: ledger.setAddedExpenses,
    setEditedExpenses: ledger.setEditedExpenses,
    setDeletedExpenseIds: ledger.setDeletedExpenseIds,
    setAddedSettlements,
  });

  const openSettlementForEdge = React.useCallback(
    (edge?: GroupDebtResource | null) => {
      const target = edge ?? derived.topCreditorEdge;
      setSelectedDebtKey(target ? getSettlementDebtKey(target) : null);
      setSettlementModalOpen(true);
    },
    [derived.topCreditorEdge],
  );

  const handleSettlementConfirmed = React.useCallback((id: string) => {
    setConfirmedSettlementIds((prev) => new Set(prev).add(id));
  }, []);

  const handleSettlementDismissed = React.useCallback((id: string) => {
    setDismissedSettlementIds((prev) => new Set(prev).add(id));
  }, []);

  const cycleLabel = formatCycleLabel(cycle);
  const shortCycleLabel = formatShortCycleLabel(cycle);
  const prevShortCycleLabel = formatShortCycleLabel(stepCycleSlugSafe(cycle, -1));
  const cycleRangePill = formatCycleRangePill(
    cycle,
    derived.activeLedgerGroup?.cycleResetDay ??
      derived.activeLedgerGroup?.billingCycleAnchorDay ??
      1,
  );

  return (
    <div className="flex flex-col gap-4 pb-20 lg:gap-6 lg:pb-12">
      <DashboardHeaderSection
        loadError={loadError ?? ledger.syncError}
        isPeriodClosed={derived.isPeriodClosed}
        activeGroupName={activeGroup?.name ?? null}
        cycleLabel={cycleLabel}
        isRefreshing={actions.isRefreshing}
        isSpinning={actions.isSpinning}
        onRetry={actions.handleRefresh}
        onExportCsv={() => void actions.handleExportCsv()}
        onRefresh={actions.handleRefresh}
      />

      <DashboardKpiRow
        kpi={ledger.kpi}
        activeLedgerGroup={derived.activeLedgerGroup}
        scopedGroupsCount={derived.scopedGroups.length}
        shortCycleLabel={shortCycleLabel}
        prevShortCycleLabel={prevShortCycleLabel}
        hasAutoSettleGroup={derived.scopedGroups.some(
          (g) => g.autoSettleOnReset !== false,
        )}
      />

      {!isDesktop && (
        <>
          <DashboardMobileActionBar
            onSettleNow={() => {
              if (derived.settleableDebts.length > 0) {
                openSettlementForEdge();
              } else {
                actions.pushToast({
                  tone: "info",
                  title: "No open balances",
                  description:
                    "There are no open peer balances to settle in this scope.",
                });
              }
            }}
            onExportCsv={() => void actions.handleExportCsv()}
          />

          <DashboardMobileInsightsCard
            isDesktop={isDesktop}
            currentUserId={currentUserId}
            scopedGroups={derived.scopedGroups}
            debtsByGroup={derived.debtsByGroup}
            kpi={ledger.kpi}
            cycleLabel={cycleLabel}
            cycleRangePill={cycleRangePill}
            initialReminderCooldowns={ledger.serverReminderCooldowns}
            pendingSettlements={derived.pendingSettlements}
            onSettlementConfirmed={handleSettlementConfirmed}
            onSettlementDismissed={handleSettlementDismissed}
            onSettleEdge={openSettlementForEdge}
            onPushToast={actions.pushToast}
            onRefresh={actions.handleRefresh}
            buildNavHref={buildNavHref}
          />
        </>
      )}

      {isDesktop && (
        <section className="motion-page-reveal motion-stagger-1 hidden grid-cols-1 gap-6 lg:grid lg:grid-cols-12">
          <DashboardCategoryBreakdownCard
            isDesktop={isDesktop}
            kpi={ledger.kpi}
            shortCycleLabel={shortCycleLabel}
            cycleLabel={cycleLabel}
            cycleRangePill={cycleRangePill}
            buildNavHref={buildNavHref}
          />

          <DashboardPeerBalancesCard
            isDesktop={isDesktop}
            currentUserId={currentUserId}
            scopedGroups={derived.scopedGroups}
            activeLedgerGroup={derived.activeLedgerGroup}
            debtsByGroup={derived.debtsByGroup}
            netSettlementCents={ledger.kpi.netSettlementCents}
            displayCurrency={ledger.kpi.displayCurrency}
            initialReminderCooldowns={ledger.serverReminderCooldowns}
            pendingSettlements={derived.pendingSettlements}
            onSettlementConfirmed={handleSettlementConfirmed}
            onSettlementDismissed={handleSettlementDismissed}
            onSettleEdge={openSettlementForEdge}
            onPushToast={actions.pushToast}
            onRefresh={actions.handleRefresh}
          />
        </section>
      )}

      <DashboardRecentTransactionsCard
        isDesktop={isDesktop}
        recentExpenses={derived.recentExpenses}
        totalCycleExpensesCount={ledger.totalCycleExpensesCount}
        hasAnyGroups={effectiveGroups.length > 0}
        cycleLabel={cycleLabel}
        currentUserId={currentUserId}
        buildNavHref={buildNavHref}
        onInspectExpense={setInspectExpense}
      />

      <DashboardModals
        settlementModalOpen={settlementModalOpen}
        onCloseSettlementModal={() => setSettlementModalOpen(false)}
        settleableDebts={derived.settleableDebts}
        currentUserId={currentUserId}
        adminGroupIds={derived.adminGroupIds}
        selectedDebtKey={selectedDebtKey}
        shellUser={shellUser}
        onSettled={actions.handleSettled}
        inspectExpense={inspectExpense}
        onCloseInspect={() => setInspectExpense(null)}
        effectiveGroups={effectiveGroups}
        editingExpense={editingExpense}
        onCloseEditing={() => setEditingExpense(null)}
        onEditExpense={setEditingExpense}
        adjustingExpense={adjustingExpense}
        onCloseAdjusting={() => setAdjustingExpense(null)}
        onAdjustExpense={setAdjustingExpense}
        deletingExpense={actions.deletingExpense}
        isDeletingExpense={actions.isDeletingExpense}
        deleteExpenseError={actions.deleteExpenseError}
        onRequestDeleteExpense={(exp) => {
          actions.setDeleteExpenseError(null);
          actions.setDeletingExpense(exp);
        }}
        onCloseDelete={() => {
          actions.setDeleteExpenseError(null);
          actions.setDeletingExpense(null);
        }}
        onConfirmDelete={() => void actions.handleConfirmSoftDelete()}
        modalGroups={derived.modalGroups}
        activeGroupId={activeGroupId}
        cycle={cycle}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onExpenseUpdated={actions.handleExpenseUpdated}
        onAdjustmentCreated={actions.handleAdjustmentCreated}
        toasts={actions.toasts}
        onDismissToast={actions.dismissToast}
      />
    </div>
  );
}
