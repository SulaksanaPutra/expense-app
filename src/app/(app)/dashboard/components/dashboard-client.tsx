"use client";

import * as React from "react";
import { DashboardCategoryBreakdownCard } from "@/app/(app)/dashboard/components/dashboard-category-breakdown-card";
import {
  DashboardHeaderSection,
  DashboardMobileActionBar,
} from "@/app/(app)/dashboard/components/dashboard-header-section";
import { DashboardKpiRow } from "@/app/(app)/dashboard/components/dashboard-kpi-row";
import { DashboardLoadingSkeleton } from "@/app/(app)/dashboard/components/dashboard-loading-skeleton";
import { DashboardMobileInsightsCard } from "@/app/(app)/dashboard/components/dashboard-mobile-insights-card";
import { DashboardModals } from "@/app/(app)/dashboard/components/dashboard-modals";
import { DashboardPeerBalancesCard } from "@/app/(app)/dashboard/components/dashboard-peer-balances-card";
import { DashboardRecentTransactionsCard } from "@/app/(app)/dashboard/components/dashboard-recent-transactions-card";
import { useOptionalGroupState } from "@/components/shared/group-state-provider";
import { resolveScopedGroups } from "@/components/shared/hooks/use-group-queries";
import { getSettlementDebtKey } from "@/components/shared/record-settlement-modal";
import { useActiveGroup } from "@/components/shell/active-group-context";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import { stepCycleSlug } from "@/utils/cycles";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { formatCycleLabel } from "@/utils/url-state";
import { useDashboardActions } from "../hooks/use-dashboard-actions";
import {
  resolveLedgerGroups,
  useDashboardDerivedState,
} from "../hooks/use-dashboard-derived-state";
import {
  formatCycleRangePill,
  formatShortCycleLabel,
  useDashboardLedgerState,
  useIsDesktop,
} from "../hooks/use-dashboard-ledger";
import { useDashboardPageSnapshot } from "../hooks/use-dashboard-page-snapshot";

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
    archivedGroupIds,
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

  const groupState = useOptionalGroupState();
  const effectiveArchivedGroupIds =
    groupState?.archivedGroupIds ?? archivedGroupIds;

  const effectiveGroups = React.useMemo(
    () =>
      resolveLedgerGroups(
        initialGroups,
        shellGroups,
        effectiveArchivedGroupIds,
      ),
    [effectiveArchivedGroupIds, initialGroups, shellGroups],
  );

  const scopedGroupsForFetch = React.useMemo(
    () =>
      resolveScopedGroups(
        effectiveGroups,
        activeGroupId,
        effectiveArchivedGroupIds,
      ),
    [activeGroupId, effectiveArchivedGroupIds, effectiveGroups],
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
    groups: effectiveGroups,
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

  useDashboardPageSnapshot({
    activeGroupId,
    activeGroupName:
      activeGroup?.name ?? derived.activeLedgerGroup?.name ?? null,
    activeGroupStatus:
      activeGroup?.status ?? derived.activeLedgerGroup?.status ?? null,
    currentUserRole:
      activeGroup?.currentUserRole ??
      derived.activeLedgerGroup?.currentUserRole ??
      null,
    cycle,
    isPeriodClosed: derived.isPeriodClosed,
    scopedGroupsCount: derived.scopedGroups.length,
    totalCycleExpensesCount: ledger.totalCycleExpensesCount,
    kpi: ledger.kpi,
    groups: effectiveGroups,
    expenses: ledger.ledgerExpenses,
    settlements: derived.settlements,
  });

  const cycleLabel = formatCycleLabel(cycle);
  const shortCycleLabel = formatShortCycleLabel(cycle);
  const prevShortCycleLabel = formatShortCycleLabel(
    stepCycleSlug(cycle, -1),
  );
  const cycleRangePill = formatCycleRangePill(
    cycle,
    derived.activeLedgerGroup?.cycleResetDay ??
      derived.activeLedgerGroup?.billingCycleAnchorDay ??
      1,
  );

  return (
    <div
      id="dashboard-page"
      data-testid="dashboard-page"
      className="flex flex-col gap-4 pb-20 lg:gap-6 lg:pb-12"
      aria-busy={ledger.isLoading}
    >
      <DashboardHeaderSection
        loadError={loadError ?? ledger.syncError}
        isPeriodClosed={derived.isPeriodClosed}
        activeGroupName={activeGroup?.name ?? null}
        cycleLabel={cycleLabel}
        isRefreshing={actions.isRefreshing || ledger.isLoading}
        isSpinning={actions.isSpinning}
        onRetry={actions.handleRefresh}
        onExportCsv={() => void actions.handleExportCsv()}
        onRefresh={actions.handleRefresh}
      />

      {ledger.isLoading ? (
        <DashboardLoadingSkeleton isDesktop={isDesktop} />
      ) : (
        <>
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
            isLoading={ledger.isLoading}
            recentExpenses={derived.recentExpenses}
            groups={effectiveGroups}
            totalCycleExpensesCount={ledger.totalCycleExpensesCount}
            hasAnyGroups={effectiveGroups.length > 0}
            cycleLabel={cycleLabel}
            currentUserId={currentUserId}
            buildNavHref={buildNavHref}
            onInspectExpense={setInspectExpense}
          />
        </>
      )}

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
