"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Download, RefreshCw } from "lucide-react";
import {
  AlertBanner,
  Badge,
  Button,
  ToastContainer,
} from "@/components/ui";
import type { ToastItem } from "@/components/ui";
import {
  AddEditExpenseModal,
  RecordSettlementModal,
  getSettlementDebtKey,
} from "@/components/expenses";
import { useActiveGroup } from "@/components/shell";
import type { ShellGroupSummary } from "@/components/shell/types";
import { ALL_GROUPS_VALUE, formatCycleLabel } from "@/components/shell/url-state";
import {
  computeExpensesKpiSummary,
  computePerGroupDebtEdges,
  evaluateExpenseLockAndSettlement,
  isBillingCycleClosedForWindow,
  stepCycleSlugSafe,
  type ExpenseBillingCycleRecord,
  type ExpenseGroupInfo,
  type ExpenseLedgerRecord,
  type ExpenseSettlementRecord,
  type SimplifiedDebtEdge,
} from "@/lib/expenses/ledger";
import { cn } from "@/lib/cn";
import type { ReminderCooldownInfo } from "@/lib/groups/reminders";
import { getBillingCycleWindow } from "@/lib/groups/service";
import { formatMinorUnits } from "@/lib/money";
import type { Database } from "@/types/database";
import { DashboardCategoryBreakdownCard } from "./DashboardCategoryBreakdownCard";
import { DashboardExpenseDetailModal } from "./DashboardExpenseDetailModal";
import { DashboardKpiRow } from "./DashboardKpiRow";
import { DashboardMobileInsightsCard } from "./DashboardMobileInsightsCard";
import { DashboardPeerBalancesCard } from "./DashboardPeerBalancesCard";
import { DashboardRecentTransactionsCard } from "./DashboardRecentTransactionsCard";
import {
  formatCycleRangePill,
  formatShortCycleLabel,
  mapDbExpenseToLedgerRecord,
  useDashboardFxRates,
  useDashboardLedgerState,
  useIsDesktop,
  type DashboardExpenseItem,
} from "./useDashboardLedger";

export type { DashboardExpenseItem };

export interface DashboardClientProps {
  initialExpenses: Array<DashboardExpenseItem | ExpenseLedgerRecord>;
  currentUserId: string;
  userBaseCurrency?: string;
  initialGroups?: ExpenseGroupInfo[];
  initialSettlements?: ExpenseSettlementRecord[];
  initialBillingCycles?: ExpenseBillingCycleRecord[];
  initialReminderCooldowns?: ReminderCooldownInfo[];
  loadError?: string | null;
}

const RECENT_TX_PAGE_SIZE = 5;

export function DashboardClient({
  initialExpenses,
  currentUserId,
  userBaseCurrency = "USD",
  initialGroups = [],
  initialSettlements = [],
  initialBillingCycles = [],
  initialReminderCooldowns = [],
  loadError = null,
}: DashboardClientProps) {
  const router = useRouter();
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
    ExpenseSettlementRecord[]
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
    React.useState<ExpenseLedgerRecord | null>(null);
  const [editingExpense, setEditingExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [adjustingExpense, setAdjustingExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [deletingExpense, setDeletingExpense] =
    React.useState<ExpenseLedgerRecord | null>(null);
  const [isDeletingExpense, setIsDeletingExpense] = React.useState(false);
  const [deleteExpenseError, setDeleteExpenseError] = React.useState<
    string | null
  >(null);
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const [isRefreshing, startRefreshTransition] = React.useTransition();
  const [isSpinning, setIsSpinning] = React.useState(false);
  const spinTimerRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    return () => {
      if (spinTimerRef.current !== null) {
        window.clearTimeout(spinTimerRef.current);
      }
    };
  }, []);

  const handleRefresh = React.useCallback(() => {
    if (spinTimerRef.current !== null) {
      window.clearTimeout(spinTimerRef.current);
    }
    setIsSpinning(true);
    spinTimerRef.current = window.setTimeout(() => {
      setIsSpinning(false);
      spinTimerRef.current = null;
    }, 500);
    startRefreshTransition(() => {
      router.refresh();
    });
  }, [router]);

  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const shellInstantTag = shellUser?.instantSettlementTag;

  // Merge initialGroups with shellGroups; per-group debt simplification is always-on per v2 spec.
  const effectiveGroups = React.useMemo<ExpenseGroupInfo[]>(() => {
    const shellById = new Map(shellGroups.map((sg) => [sg.id, sg]));
    return initialGroups.length > 0
      ? initialGroups.map((g) => {
          const sg = shellById.get(g.id);
          const nextMembers =
            shellInstantTag !== undefined
              ? g.members.map((m) =>
                  m.userId === currentUserId
                    ? {
                        ...m,
                        instantSettlementTag: shellInstantTag ?? null,
                      }
                    : m,
                )
              : g.members;
          return {
            ...g,
            defaultSplitMode: sg?.defaultSplitMode ?? g.defaultSplitMode,
            simplifyDebts: true,
            members: nextMembers,
          };
        })
      : shellGroups.map((sg) => ({
          id: sg.id,
          name: sg.name,
          slug: sg.slug ?? sg.id,
          status: sg.status,
          baseCurrency: sg.baseCurrency,
          defaultSplitMode: sg.defaultSplitMode ?? "EQUAL",
          simplifyDebts: true,
          operationalBudgetCents: null,
          billingCycleAnchorDay: 1,
          cycleResetDay: 1,
          autoSettleOnReset: true,
          currentUserRole: null,
          currentUserStatus: sg.currentUserStatus ?? null,
          members: sg.members.map((m) => ({
            userId: m.id,
            name: m.name,
            status: "ACTIVE",
            instantSettlementTag:
              m.id === currentUserId ? (shellInstantTag ?? null) : null,
          })),
        }));
  }, [currentUserId, initialGroups, shellGroups, shellInstantTag]);

  const settlements = React.useMemo(() => {
    const byId = new Map<string, ExpenseSettlementRecord>();
    for (const item of addedSettlements) {
      if (dismissedSettlementIds.has(item.id)) continue;
      byId.set(
        item.id,
        confirmedSettlementIds.has(item.id)
          ? { ...item, status: "CONFIRMED" }
          : item,
      );
    }
    for (const item of initialSettlements) {
      if (dismissedSettlementIds.has(item.id) || byId.has(item.id)) continue;
      byId.set(
        item.id,
        confirmedSettlementIds.has(item.id)
          ? { ...item, status: "CONFIRMED" }
          : item,
      );
    }
    return Array.from(byId.values());
  }, [
    addedSettlements,
    confirmedSettlementIds,
    dismissedSettlementIds,
    initialSettlements,
  ]);

  const {
    ledgerExpenses,
    setAddedExpenses,
    setEditedExpenses,
    setDeletedExpenseIds,
  } = useDashboardLedgerState({
    initialExpenses,
    initialBillingCycles,
    effectiveGroups,
    settlements,
    currentUserId,
  });

  const modalGroups = React.useMemo<ShellGroupSummary[]>(() => {
    const shellById = new Map(shellGroups.map((g) => [g.id, g]));
    return effectiveGroups.map((g) => {
      const existing = shellById.get(g.id);
      if (existing) return existing;
      return {
        id: g.id,
        name: g.name,
        slug: g.slug,
        status: g.status,
        groupType: "RESIDENTIAL",
        baseCurrency: g.baseCurrency,
        defaultSplitMode: g.defaultSplitMode,
        activeSplitCount: 0,
        members: g.members
          .filter((m) => m.status === "ACTIVE")
          .map((m) => ({
            id: m.userId,
            name: m.name,
          })),
      };
    });
  }, [effectiveGroups, shellGroups]);

  const scopedGroups = React.useMemo(
    () =>
      activeGroupId === ALL_GROUPS_VALUE
        ? effectiveGroups
        : effectiveGroups.filter((g) => g.id === activeGroupId),
    [activeGroupId, effectiveGroups],
  );

  const pendingSettlements = React.useMemo(() => {
    const scopedIds = new Set(scopedGroups.map((g) => g.id));
    return settlements.filter(
      (s) => s.status === "PENDING_CONFIRMATION" && scopedIds.has(s.groupId),
    );
  }, [scopedGroups, settlements]);

  const activeLedgerGroup = React.useMemo(
    () =>
      activeGroupId === ALL_GROUPS_VALUE
        ? null
        : (effectiveGroups.find((g) => g.id === activeGroupId) ?? null),
    [activeGroupId, effectiveGroups],
  );

  const effectiveDisplayCurrency = (
    shellUser?.displayCurrency ??
    userBaseCurrency ??
    "USD"
  )
    .trim()
    .toUpperCase();

  const activeFxRates = useDashboardFxRates(
    activeGroupId,
    effectiveDisplayCurrency,
    effectiveGroups,
  );

  const kpi = React.useMemo(
    () =>
      computeExpensesKpiSummary({
        expenses: ledgerExpenses,
        groups: effectiveGroups,
        settlements,
        activeGroupId,
        cycleSlug: cycle,
        currentUserId,
        userBaseCurrency: effectiveDisplayCurrency,
        personalShareCapCents: null,
        fxRates: activeFxRates,
      }),
    [
      activeFxRates,
      activeGroupId,
      currentUserId,
      cycle,
      effectiveDisplayCurrency,
      effectiveGroups,
      ledgerExpenses,
      settlements,
    ],
  );

  // Strictly per-group edge computation (never nets across groups)
  const debtsByGroup = React.useMemo(
    () =>
      scopedGroups.map((group) => ({
        group,
        edges: computePerGroupDebtEdges({
          group,
          expenses: ledgerExpenses,
          settlements,
        }),
      })),
    [ledgerExpenses, scopedGroups, settlements],
  );

  const allScopedEdges = React.useMemo(
    () => debtsByGroup.flatMap((entry) => entry.edges),
    [debtsByGroup],
  );

  const adminGroupIds = React.useMemo(
    () =>
      scopedGroups
        .filter((group) => {
          const member = group.members.find((m) => m.userId === currentUserId);
          const userStatus = group.currentUserStatus ?? member?.status ?? null;
          return userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
        })
        .map((group) => group.id),
    [currentUserId, scopedGroups],
  );

  const settleableDebts = React.useMemo(() => {
    const allowed = debtsByGroup.flatMap(({ group, edges }) => {
      if (group.status === "ARCHIVED") return [];
      const member = group.members.find((m) => m.userId === currentUserId);
      const userStatus = group.currentUserStatus ?? member?.status ?? null;
      const isActiveAdmin =
        userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
      return isActiveAdmin
        ? edges
        : edges.filter(
            (edge) =>
              edge.payerId === currentUserId ||
              edge.recipientId === currentUserId,
          );
    });

    return allowed.sort((a, b) => {
      const rank = (edge: SimplifiedDebtEdge) =>
        edge.payerId === currentUserId
          ? 0
          : edge.recipientId === currentUserId
            ? 1
            : 2;
      return rank(a) - rank(b) || b.amountCents - a.amountCents;
    });
  }, [currentUserId, debtsByGroup]);

  const youOweEdges = React.useMemo(
    () => allScopedEdges.filter((edge) => edge.payerId === currentUserId),
    [allScopedEdges, currentUserId],
  );

  const topCreditorEdge = youOweEdges[0] ?? null;

  const isCycleClosed = React.useMemo(
    () =>
      scopedGroups.length > 0 &&
      scopedGroups.every((g) =>
        isBillingCycleClosedForWindow(
          g.id,
          cycle,
          g.billingCycleAnchorDay,
          initialBillingCycles,
        ),
      ),
    [cycle, initialBillingCycles, scopedGroups],
  );

  const cycleExpenses = React.useMemo(() => {
    return ledgerExpenses.filter((exp) => {
      if (activeGroupId !== ALL_GROUPS_VALUE && exp.groupId !== activeGroupId) {
        return false;
      }
      const { startMs, endMs } = getBillingCycleWindow(
        cycle,
        exp.groupBillingAnchorDay || 1,
      );
      const expMs = Date.parse(exp.expenseDate);
      return Number.isFinite(expMs) && expMs >= startMs && expMs < endMs;
    });
  }, [activeGroupId, cycle, ledgerExpenses]);

  const recentExpenses = React.useMemo(
    () => cycleExpenses.slice(0, RECENT_TX_PAGE_SIZE),
    [cycleExpenses],
  );

  const openSettlementForEdge = React.useCallback(
    (edge?: SimplifiedDebtEdge | null) => {
      if (edge) {
        setSelectedDebtKey(getSettlementDebtKey(edge));
      } else if (topCreditorEdge) {
        setSelectedDebtKey(getSettlementDebtKey(topCreditorEdge));
      } else {
        setSelectedDebtKey(null);
      }
      setSettlementModalOpen(true);
    },
    [topCreditorEdge],
  );

  const handleExportCsv = () => {
    const scopeParam = activeGroupId || ALL_GROUPS_VALUE;
    const url = `/api/expenses/export?group=${encodeURIComponent(scopeParam)}&cycle=${encodeURIComponent(cycle)}&format=csv`;
    const link = document.createElement("a");
    link.href = url;
    const scopeLabel = activeGroup?.slug ?? "all-groups";
    link.download = `ledgersplit-${scopeLabel}-${cycle}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    pushToast({
      tone: "success",
      title: "CSV export started",
      description: `Downloading ${activeGroup ? activeGroup.name : "All Groups"} transactions for ${formatCycleLabel(cycle)}.`,
    });
  };

  const handleExpenseUpdated = React.useCallback(
    (payload: {
      expense: Database["public"]["Tables"]["expenses"]["Row"];
      revision?: Database["public"]["Tables"]["expense_revisions"]["Row"];
      notifications?: Database["public"]["Tables"]["notifications"]["Row"][];
    }) => {
      const updated = payload.expense;
      const breakdown = Array.isArray(updated.split_breakdown)
        ? updated.split_breakdown
        : [];
      const lockEval = evaluateExpenseLockAndSettlement({
        expense: {
          id: updated.id,
          groupId: updated.group_id,
          paidBy: updated.paid_by,
          expenseDate: updated.expense_date,
          isLocked: Boolean(updated.is_locked),
          splitBreakdown: breakdown,
        },
        currentUserId,
        billingCycles: initialBillingCycles,
        settlements,
      });

      const nextRecord = mapDbExpenseToLedgerRecord(
        updated,
        effectiveGroups,
        lockEval,
      );

      setEditedExpenses((prev) => ({ ...prev, [updated.id]: nextRecord }));
      pushToast({
        tone: "success",
        title: "Expense updated",
        description: `${updated.description} (${formatMinorUnits(updated.amount_cents, updated.currency)}) saved.`,
      });
      router.refresh();
    },
    [
      currentUserId,
      effectiveGroups,
      initialBillingCycles,
      pushToast,
      router,
      setEditedExpenses,
      settlements,
    ],
  );

  const handleAdjustmentCreated = React.useCallback(
    (created: Database["public"]["Tables"]["expenses"]["Row"]) => {
      const newRecord = mapDbExpenseToLedgerRecord(created, effectiveGroups);
      setAddedExpenses((prev) =>
        prev.some((item) => item.id === newRecord.id)
          ? prev
          : [newRecord, ...prev],
      );
      pushToast({
        tone: "success",
        title: "Offsetting adjustment logged",
        description: `${created.description} (${formatMinorUnits(created.amount_cents, created.currency)}) added to ${newRecord.groupName}.`,
      });
      router.refresh();
    },
    [effectiveGroups, pushToast, router, setAddedExpenses],
  );

  const handleConfirmSoftDelete = React.useCallback(async () => {
    if (!deletingExpense || isDeletingExpense) return;
    setDeleteExpenseError(null);
    setIsDeletingExpense(true);

    try {
      const res = await fetch(
        `/api/groups/${encodeURIComponent(deletingExpense.groupId)}/expenses/${encodeURIComponent(deletingExpense.id)}`,
        { method: "DELETE" },
      );
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
      } | null;

      if (!res.ok) {
        setDeleteExpenseError(
          data?.error || "Unable to delete expense. Please try again.",
        );
        setIsDeletingExpense(false);
        return;
      }

      const deletedTarget = deletingExpense;
      setDeletedExpenseIds((prev) =>
        prev.includes(deletedTarget.id) ? prev : [...prev, deletedTarget.id],
      );
      setDeletingExpense(null);
      setIsDeletingExpense(false);
      pushToast({
        tone: "success",
        title: "Expense deleted",
        description: `${deletedTarget.description} removed from active balances and ledger.`,
      });
      router.refresh();
    } catch {
      setDeleteExpenseError("Network error while deleting expense.");
      setIsDeletingExpense(false);
    }
  }, [deletingExpense, isDeletingExpense, pushToast, router, setDeletedExpenseIds]);

  const cycleLabel = formatCycleLabel(cycle);
  const shortCycleLabel = formatShortCycleLabel(cycle);
  const prevShortCycleLabel = formatShortCycleLabel(stepCycleSlugSafe(cycle, -1));
  const cycleRangePill = formatCycleRangePill(
    cycle,
    activeLedgerGroup?.cycleResetDay ?? activeLedgerGroup?.billingCycleAnchorDay ?? 1,
  );

  return (
    <div className="flex flex-col gap-4 pb-20 lg:gap-6 lg:pb-12">
      {loadError && (
        <AlertBanner
          id="dashboard-load-error-banner"
          tone="error"
          title="Could not load all dashboard metrics"
          description={loadError}
          action={
            <Button
              id="dashboard-load-error-retry-btn"
              type="button"
              variant="secondary"
              size="sm"
              aria-label="Retry loading dashboard metrics"
              onClick={() => router.refresh()}
            >
              Retry
            </Button>
          }
        />
      )}

      {/* Page Header */}
      <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-headline-lg leading-tight font-semibold tracking-tight text-ink lg:text-3xl">
              Dashboard Overview
            </h1>
            {isCycleClosed && (
              <Badge
                tone="warning"
                size="sm"
                data-testid="settled-closed-period-badge"
              >
                Settled / Closed Period
              </Badge>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <Badge tone="info" size="sm" data-testid="dashboard-active-group-badge">
              {activeGroup ? activeGroup.name : "All active groups"}
            </Badge>
            <Badge tone="neutral" size="sm" data-testid="dashboard-active-cycle-badge">
              {cycleLabel}
            </Badge>
          </div>
        </div>

        <div className="hidden shrink-0 items-center gap-2.5 lg:flex">
          <Button
            id="dashboard-export-csv-btn"
            type="button"
            variant="secondary"
            size="md"
            leftIcon={<Download className="h-3.5 w-3.5 text-ink-muted-48" aria-hidden="true" />}
            onClick={handleExportCsv}
            className="whitespace-nowrap text-xs font-medium"
          >
            Export CSV
          </Button>
          <Button
            id="dashboard-refresh-btn"
            type="button"
            variant="icon-circle"
            size="sm"
            aria-label="Refresh dashboard"
            title="Refresh balances"
            onClick={handleRefresh}
            className="h-9 w-9 border border-hairline bg-canvas p-0 text-ink-muted-80 hover:bg-surface-pearl"
          >
            <RefreshCw
              className={cn(
                "h-4 w-4 shrink-0",
                isRefreshing
                  ? "animate-spin"
                  : isSpinning && "motion-refresh-spin",
              )}
              aria-hidden="true"
            />
          </Button>
        </div>
      </section>

      {/* Row 1: 3-Column KPI Row */}
      <DashboardKpiRow
        kpi={kpi}
        activeLedgerGroup={activeLedgerGroup}
        scopedGroupsCount={scopedGroups.length}
        shortCycleLabel={shortCycleLabel}
        prevShortCycleLabel={prevShortCycleLabel}
        hasAutoSettleGroup={scopedGroups.some((g) => g.autoSettleOnReset !== false)}
      />

      {/* Mobile Primary Pill Action Row (< lg) */}
      {!isDesktop && (
      <>
      <div className="flex items-center gap-2 lg:hidden">
        <Button
          type="button"
          variant="primary"
          size="md"
          data-testid="mobile-settle-now-btn"
          onClick={() => {
            if (settleableDebts.length > 0) {
              openSettlementForEdge();
            } else {
              pushToast({
                tone: "info",
                title: "No open balances",
                description:
                  "There are no open peer balances to settle in this scope.",
              });
            }
          }}
          className="flex-1 text-xs font-semibold"
        >
          Settle Now
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="md"
          data-testid="mobile-export-csv-btn"
          leftIcon={
            <Download
              className="h-3.5 w-3.5 text-ink-muted-48"
              aria-hidden="true"
            />
          }
          onClick={handleExportCsv}
          className="px-4 text-xs font-medium whitespace-nowrap text-ink-muted-80"
        >
          Export CSV
        </Button>
      </div>

      {/* Mobile Segmented Insights Card (< lg) */}
      <DashboardMobileInsightsCard
        isDesktop={isDesktop}
        currentUserId={currentUserId}
        scopedGroups={scopedGroups}
        debtsByGroup={debtsByGroup}
        kpi={kpi}
        cycleLabel={cycleLabel}
        cycleRangePill={cycleRangePill}
        initialReminderCooldowns={initialReminderCooldowns}
        pendingSettlements={pendingSettlements}
        onSettlementConfirmed={(settlementId) => {
          setConfirmedSettlementIds((prev) => {
            const next = new Set(prev);
            next.add(settlementId);
            return next;
          });
        }}
        onSettlementDismissed={(settlementId) => {
          setDismissedSettlementIds((prev) => {
            const next = new Set(prev);
            next.add(settlementId);
            return next;
          });
        }}
        onSettleEdge={openSettlementForEdge}
        onPushToast={pushToast}
        onRefresh={() => router.refresh()}
        buildNavHref={buildNavHref}
      />
      </>
      )}

      {/* Row 2: Monthly Category Breakdown (7 cols) + Peer Balances (5 cols) */}
      {isDesktop && (
      <section className="motion-page-reveal motion-stagger-1 hidden grid-cols-1 gap-6 lg:grid lg:grid-cols-12">
        <DashboardCategoryBreakdownCard
          isDesktop={isDesktop}
          kpi={kpi}
          shortCycleLabel={shortCycleLabel}
          cycleLabel={cycleLabel}
          cycleRangePill={cycleRangePill}
          buildNavHref={buildNavHref}
        />

        <DashboardPeerBalancesCard
          isDesktop={isDesktop}
          currentUserId={currentUserId}
          scopedGroups={scopedGroups}
          activeLedgerGroup={activeLedgerGroup}
          debtsByGroup={debtsByGroup}
          netSettlementCents={kpi.netSettlementCents}
          displayCurrency={kpi.displayCurrency}
          initialReminderCooldowns={initialReminderCooldowns}
          pendingSettlements={pendingSettlements}
          onSettlementConfirmed={(settlementId) => {
            setConfirmedSettlementIds((prev) => {
              const next = new Set(prev);
              next.add(settlementId);
              return next;
            });
          }}
          onSettlementDismissed={(settlementId) => {
            setDismissedSettlementIds((prev) => {
              const next = new Set(prev);
              next.add(settlementId);
              return next;
            });
          }}
          onSettleEdge={openSettlementForEdge}
          onPushToast={pushToast}
          onRefresh={() => router.refresh()}
        />
      </section>
      )}

      {/* Recent Shared Transactions */}
      <DashboardRecentTransactionsCard
        isDesktop={isDesktop}
        recentExpenses={recentExpenses}
        totalCycleExpensesCount={cycleExpenses.length}
        hasAnyGroups={effectiveGroups.length > 0}
        cycleLabel={cycleLabel}
        currentUserId={currentUserId}
        buildNavHref={buildNavHref}
        onInspectExpense={setInspectExpense}
      />

      <RecordSettlementModal
        open={settlementModalOpen}
        onClose={() => setSettlementModalOpen(false)}
        debts={settleableDebts}
        currentUserId={currentUserId}
        adminGroupIds={adminGroupIds}
        initialDebtKey={selectedDebtKey}
        defaultPaymentRail={shellUser?.defaultPaymentRail}
        currentUserInstantTag={shellUser?.instantSettlementTag}
        onSettled={(settlement) => {
          const settlementStatus = settlement.status ?? "CONFIRMED";
          setAddedSettlements((prev) => [
            {
              id: settlement.id,
              groupId: settlement.group_id,
              payerId: settlement.payer_id,
              recipientId: settlement.recipient_id,
              amountCents: Number(settlement.amount_cents),
              currency: settlement.currency,
              status: settlementStatus,
              settledAt: settlement.settled_at,
            },
            ...prev,
          ]);
          pushToast({
            tone: settlementStatus === "PENDING_CONFIRMATION" ? "info" : "success",
            title:
              settlementStatus === "PENDING_CONFIRMATION"
                ? "Payment marked as paid"
                : "Settlement recorded",
            description:
              settlementStatus === "PENDING_CONFIRMATION"
                ? `Sent ${formatMinorUnits(Number(settlement.amount_cents), settlement.currency)} via ${settlement.payment_rail} for recipient confirmation.`
                : `Logged ${formatMinorUnits(Number(settlement.amount_cents), settlement.currency)} via ${settlement.payment_rail}.`,
          });
          router.refresh();
        }}
      />

      <DashboardExpenseDetailModal
        inspectExpense={inspectExpense}
        onCloseInspect={() => setInspectExpense(null)}
        effectiveGroups={effectiveGroups}
        currentUserId={currentUserId}
        onEditExpense={setEditingExpense}
        onRequestDeleteExpense={(exp) => {
          setDeleteExpenseError(null);
          setDeletingExpense(exp);
        }}
        onAdjustExpense={setAdjustingExpense}
        deletingExpense={deletingExpense}
        isDeletingExpense={isDeletingExpense}
        deleteExpenseError={deleteExpenseError}
        onCloseDelete={() => {
          setDeleteExpenseError(null);
          setDeletingExpense(null);
        }}
        onConfirmDelete={handleConfirmSoftDelete}
      />

      {/* Edit Expense Modal */}
      <AddEditExpenseModal
        open={editingExpense !== null}
        onClose={() => setEditingExpense(null)}
        mode="edit"
        expense={editingExpense}
        onSwitchToAdjustment={() => {
          const target = editingExpense;
          setEditingExpense(null);
          if (target) setAdjustingExpense(target);
        }}
        groups={modalGroups}
        activeGroupId={editingExpense?.groupId ?? activeGroupId}
        currentUser={
          shellUser ?? {
            id: currentUserId,
            fullName: "Member",
            email: "",
          }
        }
        cycle={cycle}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onUpdated={handleExpenseUpdated}
      />

      {/* Offsetting Adjustment Modal */}
      <AddEditExpenseModal
        open={adjustingExpense !== null}
        onClose={() => setAdjustingExpense(null)}
        mode="adjustment"
        expense={adjustingExpense}
        groups={modalGroups}
        activeGroupId={adjustingExpense?.groupId ?? activeGroupId}
        currentUser={
          shellUser ?? {
            id: currentUserId,
            fullName: "Member",
            email: "",
          }
        }
        cycle={cycle}
        onReceiptStorageUsedBytesChange={updateReceiptStorageUsedBytes}
        onCreated={handleAdjustmentCreated}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
