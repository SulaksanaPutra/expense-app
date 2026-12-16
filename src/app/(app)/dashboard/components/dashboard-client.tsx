"use client";

import * as React from "react";
import { DashboardCategoryBreakdownCard } from "@/app/(app)/dashboard/components/dashboard-category-breakdown-card";
import {
  DashboardHeaderSection,
  DashboardMobileActionBar,
} from "@/app/(app)/dashboard/components/dashboard-header-section";
import { DashboardKpiRow } from "@/app/(app)/dashboard/components/dashboard-kpi-row";
import { DashboardMobileInsightsCard } from "@/app/(app)/dashboard/components/dashboard-mobile-insights-card";
import { DashboardModals } from "@/app/(app)/dashboard/components/dashboard-modals";
import { DashboardPeerBalancesCard } from "@/app/(app)/dashboard/components/dashboard-peer-balances-card";
import { DashboardRecentTransactionsCard } from "@/app/(app)/dashboard/components/dashboard-recent-transactions-card";
import { getSettlementDebtKey } from "@/components/shared/record-settlement-modal";
import { useActiveGroup } from "@/components/shell/active-group-context";
import { usePublishPageSnapshot } from "@/components/shell/page-snapshot-context";
import { Card } from "@/components/ui/card";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";
import type { BillingCycleResource } from "@/dto/billing-cycles";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { ExpenseResource } from "@/dto/expenses";
import type { GroupBalanceResource } from "@/dto/group-balances";
import type { GroupCycleSummaryResource } from "@/dto/group-cycle-summaries";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnits } from "@/utils/money";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/utils/url-state";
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

  const effectiveGroups = React.useMemo(
    () => resolveLedgerGroups(initialGroups, shellGroups, archivedGroupIds),
    [archivedGroupIds, initialGroups, shellGroups],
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

  const normalizedActiveGroupId =
    !activeGroupId || activeGroupId === ALL_GROUPS_VALUE ? null : activeGroupId;
  const snapshotGroupName =
    activeGroup?.name ?? derived.activeLedgerGroup?.name ?? null;
  const snapshotGroupStatus =
    activeGroup?.status ?? derived.activeLedgerGroup?.status ?? null;
  const snapshotUserRole =
    activeGroup?.currentUserRole ?? derived.activeLedgerGroup?.currentUserRole ?? null;
  const dashboardSnapshot = React.useMemo<HelperPageSnapshotRequest>(
    () => ({
      pageId: "dashboard",
      pathname: "/dashboard",
      activeGroupId: normalizedActiveGroupId,
      activeGroupName: snapshotGroupName,
      activeGroupStatus: snapshotGroupStatus,
      currentUserRole: snapshotUserRole,
      cycleSlug: cycle,
      currency: ledger.kpi.displayCurrency,
      isCycleLocked: derived.isPeriodClosed,
      visibleKpis: [
        {
          label: "Net Position",
          value: formatMinorUnits(
            ledger.kpi.netSettlementCents,
            ledger.kpi.displayCurrency,
            { showPlus: true },
          ),
        },
        {
          label: "Total Spent",
          value: formatMinorUnits(
            ledger.kpi.totalGroupExpensesCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "Your Share",
          value: formatMinorUnits(
            ledger.kpi.personalShareCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "You Owe",
          value: formatMinorUnits(
            ledger.kpi.youOweCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "Owed to You",
          value: formatMinorUnits(
            ledger.kpi.owedToYouCents,
            ledger.kpi.displayCurrency,
          ),
        },
        {
          label: "Transactions",
          value: String(ledger.totalCycleExpensesCount),
        },
      ],
      activeFilterSummary:
        normalizedActiveGroupId === null
          ? `All active groups (${derived.scopedGroups.length})`
          : null,
    }),
    [
      cycle,
      derived.isPeriodClosed,
      derived.scopedGroups.length,
      ledger.kpi.displayCurrency,
      ledger.kpi.netSettlementCents,
      ledger.kpi.owedToYouCents,
      ledger.kpi.personalShareCents,
      ledger.kpi.totalGroupExpensesCents,
      ledger.kpi.youOweCents,
      ledger.totalCycleExpensesCount,
      normalizedActiveGroupId,
      snapshotGroupName,
      snapshotGroupStatus,
      snapshotUserRole,
    ],
  );
  usePublishPageSnapshot(dashboardSnapshot);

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
        <div
          data-testid="dashboard-group-loading"
          role="status"
          aria-label="Loading group overview"
          className="flex flex-col gap-6"
        >
          {isDesktop ? (
            <>
              <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
                {[0, 1, 2].map((idx) => (
                  <Card
                    key={idx}
                    variant="kpi"
                    padding="md"
                    className="flex flex-col gap-4"
                  >
                    <div className="flex items-center justify-between">
                      <div className="h-3 w-36 animate-pulse rounded-full bg-hairline" />
                      <div className="h-8 w-8 animate-pulse rounded-full bg-surface-container-low" />
                    </div>
                    <div className="h-9 w-36 animate-pulse rounded-full bg-hairline" />
                    <div className="h-3.5 w-48 animate-pulse rounded-full bg-hairline/70" />
                    <div className="border-t border-divider-soft pt-3">
                      <div className="h-3 w-40 animate-pulse rounded-full bg-hairline/60" />
                    </div>
                  </Card>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <Card
                  variant="section"
                  padding="md"
                  className="flex flex-col gap-4 lg:col-span-7"
                >
                  <div className="flex items-center justify-between">
                    <div className="space-y-2">
                      <div className="h-5 w-48 animate-pulse rounded-full bg-hairline" />
                      <div className="h-3.5 w-60 animate-pulse rounded-full bg-hairline/70" />
                    </div>
                    <div className="h-6 w-24 animate-pulse rounded-pill bg-surface-container-low" />
                  </div>
                  <div className="h-2.5 w-full animate-pulse rounded-pill bg-surface-container-low" />
                  <div className="space-y-3 pt-1">
                    {[0, 1, 2, 3].map((row) => (
                      <div
                        key={row}
                        className="flex items-center justify-between gap-4"
                      >
                        <div className="h-4 w-36 animate-pulse rounded-full bg-hairline/80" />
                        <div className="h-4 w-20 animate-pulse rounded-full bg-hairline/70" />
                      </div>
                    ))}
                  </div>
                </Card>

                <Card
                  variant="section"
                  padding="md"
                  className="flex flex-col gap-4 lg:col-span-5"
                >
                  <div className="space-y-2">
                    <div className="h-5 w-36 animate-pulse rounded-full bg-hairline" />
                    <div className="h-3.5 w-52 animate-pulse rounded-full bg-hairline/70" />
                  </div>
                  <div className="space-y-3">
                    {[0, 1, 2].map((row) => (
                      <div
                        key={row}
                        className="flex items-center justify-between rounded-panel border border-divider-soft bg-surface-pearl p-3"
                      >
                        <div className="flex items-center gap-3">
                          <div className="h-8 w-8 animate-pulse rounded-full bg-hairline" />
                          <div className="space-y-1.5">
                            <div className="h-3.5 w-24 animate-pulse rounded-full bg-hairline" />
                            <div className="h-3 w-32 animate-pulse rounded-full bg-hairline/70" />
                          </div>
                        </div>
                        <div className="h-7 w-16 animate-pulse rounded-pill bg-hairline" />
                      </div>
                    ))}
                  </div>
                </Card>
              </div>
            </>
          ) : (
            <>
              <Card
                variant="kpi"
                padding="md"
                className="flex flex-col gap-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="h-3 w-36 max-w-full animate-pulse rounded-full bg-hairline" />
                  <div className="h-7 w-7 shrink-0 animate-pulse rounded-full bg-surface-container-low" />
                </div>
                <div className="h-8 w-36 max-w-full animate-pulse rounded-full bg-hairline" />
                <div className="flex items-center gap-2">
                  <div className="h-5 w-20 shrink-0 animate-pulse rounded-pill bg-surface-container-low" />
                  <div className="h-3.5 w-28 max-w-full animate-pulse rounded-full bg-hairline/70" />
                </div>
                <div className="flex items-center justify-between border-t border-divider-soft pt-3">
                  <div className="flex items-center gap-1.5">
                    <div className="h-1.5 w-5 animate-pulse rounded-pill bg-hairline" />
                    <div className="h-1.5 w-1.5 animate-pulse rounded-pill bg-hairline/60" />
                    <div className="h-1.5 w-1.5 animate-pulse rounded-pill bg-hairline/60" />
                  </div>
                  <div className="h-4 w-16 animate-pulse rounded-full bg-hairline/70" />
                </div>
              </Card>

              <Card
                variant="section"
                padding="sm"
                className="flex flex-col gap-3.5 p-4"
              >
                <div className="grid grid-cols-3 gap-1.5 rounded-pill bg-surface-container-low p-1">
                  {[0, 1, 2].map((tab) => (
                    <div
                      key={tab}
                      className="h-7 animate-pulse rounded-pill bg-surface-container-lowest"
                    />
                  ))}
                </div>
                <div className="space-y-2.5">
                  {[0, 1, 2].map((row) => (
                    <div
                      key={row}
                      className="flex items-center justify-between gap-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-3"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2.5">
                        <div className="h-8 w-8 shrink-0 animate-pulse rounded-full bg-hairline" />
                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="h-3.5 w-24 max-w-full animate-pulse rounded-full bg-hairline" />
                          <div className="h-3 w-32 max-w-full animate-pulse rounded-full bg-hairline/70" />
                        </div>
                      </div>
                      <div className="h-7 w-16 shrink-0 animate-pulse rounded-pill bg-hairline" />
                    </div>
                  ))}
                </div>
              </Card>
            </>
          )}

          <Card variant="section" padding="md" className="flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <div className="h-5 w-48 animate-pulse rounded-full bg-hairline" />
                <div className="h-3.5 w-64 max-w-full animate-pulse rounded-full bg-hairline/70" />
              </div>
              <div className="h-4 w-32 animate-pulse rounded-full bg-hairline" />
            </div>
            <div className="space-y-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-4">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-10 w-full animate-pulse rounded-full bg-surface-container-low"
                />
              ))}
            </div>
          </Card>

          <span className="sr-only">Loading group overview...</span>
        </div>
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
            recentExpenses={derived.recentExpenses}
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
