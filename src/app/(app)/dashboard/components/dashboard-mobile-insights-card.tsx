"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";
import type { computeDashboardKpiSummary } from "@/app/(app)/dashboard/utils/dashboard-rollup";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl, TabPanel } from "@/components/ui/segmented-control";
import type { ToastItemProps } from "@/components/ui/toast";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import { DashboardMobileCategoriesTab } from "@/app/(app)/dashboard/components/dashboard-mobile-categories-tab";
import { DashboardPendingSettlementsBanner } from "@/app/(app)/dashboard/components/dashboard-pending-settlements-banner";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  useDashboardMobileActions,
} from "@/app/(app)/dashboard/hooks/use-dashboard-mobile-actions";

export interface DashboardMobileInsightsCardProps {
  isDesktop: boolean;
  currentUserId: string;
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
  debtsByGroup: Array<{
    group: {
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
    };
    edges: GroupDebtResource[];
  }>;
  kpi: ReturnType<typeof computeDashboardKpiSummary>;
  cycleLabel: string;
  cycleRangePill: string;
  initialReminderCooldowns: ReminderCooldownResource[];
  pendingSettlements?: SettlementResource[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onSettleEdge: (edge: GroupDebtResource) => void;
  onPushToast: (toast: Omit<ToastItemProps, "id">) => void;
  onRefresh: () => void;
  buildNavHref: (path: string) => string;
}

export function DashboardMobileInsightsCard({
  isDesktop,
  currentUserId,
  scopedGroups,
  debtsByGroup,
  kpi,
  cycleLabel,
  cycleRangePill,
  initialReminderCooldowns,
  pendingSettlements = [],
  onSettlementConfirmed,
  onSettlementDismissed,
  onSettleEdge,
  onPushToast,
  onRefresh,
  buildNavHref,
}: DashboardMobileInsightsCardProps) {
  const [activeTab, setActiveTab] = React.useState<"peers" | "categories">(
    "peers",
  );
  const cardRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      const categoriesTab = node?.querySelector<HTMLElement>(
        "#mobile-insights-tab-categories",
      );
      if (!categoriesTab) return;
      if (!isDesktop) {
        categoriesTab.setAttribute("data-tour", "category-breakdown");
      } else {
        categoriesTab.removeAttribute("data-tour");
      }
    },
    [isDesktop],
  );

  const {
    sendingReminderKeys,
    pendingActionIds,
    getActiveCooldown,
    handleSendSingleReminder,
    handlePendingSettlementAction,
  } = useDashboardMobileActions({
    isDesktop,
    currentUserId,
    initialReminderCooldowns,
    onSettlementConfirmed,
    onSettlementDismissed,
    onPushToast,
    onRefresh,
  });

  const memberByGroupAndUserId = React.useMemo(() => {
    const outer = new Map<
      string,
      Map<
        string,
        {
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
        }["members"][number]
      >
    >();
    for (const g of scopedGroups) {
      outer.set(g.id, new Map(g.members.map((m) => [m.userId, m])));
    }
    return outer;
  }, [scopedGroups]);

  const peerRows = React.useMemo(
    () =>
      debtsByGroup.flatMap(({ group, edges }) =>
        edges.map((edge) => ({ group, edge })),
      ),
    [debtsByGroup],
  );

  return (
    <Card
      ref={cardRef}
      variant="section"
      padding="sm"
      data-testid={!isDesktop ? "peer-balances-card" : undefined}
      data-tour={!isDesktop ? "peer-balances" : undefined}
      className="flex flex-col gap-3.5 bg-surface-container-lowest p-4 lg:hidden"
    >
      <SegmentedControl<"peers" | "categories">
        value={activeTab}
        onChange={setActiveTab}
        variant="pill-tabs"
        fullWidth
        ariaLabel="Dashboard insights"
        idPrefix="mobile-insights"
        className="min-w-0"
        tabClassName="min-w-0 px-2 text-xs tracking-normal sm:px-3"
        options={[
          { value: "peers", label: `Peer Balances (${peerRows.length})` },
          {
            value: "categories",
            label: `Categories (${kpi.categoryTotals.length})`,
          },
        ]}
      />

      <TabPanel
        active={activeTab === "peers"}
        tabId="mobile-insights-tab-peers"
        className="space-y-2.5"
      >
        <DashboardPendingSettlementsBanner
          variant="mobile"
          currentUserId={currentUserId}
          scopedGroups={scopedGroups}
          pendingSettlements={pendingSettlements}
          pendingActionIds={pendingActionIds}
          onAction={handlePendingSettlementAction}
        />

        {scopedGroups.length === 0 ? (
          <EmptyState
            title="No split groups yet"
            description="Create or join a split group to track peer balances."
            className="max-w-none rounded-panel border border-divider-soft bg-surface-pearl p-3"
          />
        ) : peerRows.length === 0 ? (
          <EmptyState
            title="All balances settled"
            description="All peer balances are settled."
            className="max-w-none rounded-panel border border-divider-soft bg-surface-pearl p-3"
          />
        ) : (
          peerRows.map(({ group, edge }) => {
            const isYouOwe = edge.payerId === currentUserId;
            const isOwedToYou = edge.recipientId === currentUserId;
            const member = memberByGroupAndUserId
              .get(group.id)
              ?.get(currentUserId);
            const userStatus =
              group.currentUserStatus ?? member?.status ?? null;
            const isActiveAdmin =
              userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
            const canSettle =
              group.status !== "ARCHIVED" &&
              (isYouOwe || isOwedToYou || isActiveAdmin);
            const canRemind =
              group.status !== "ARCHIVED" &&
              isOwedToYou &&
              userStatus === "ACTIVE";
            const reminderKey = getReminderCooldownKey(
              edge.groupId,
              edge.payerId,
            );
            const reminderCooldown = canRemind
              ? getActiveCooldown(edge.groupId, edge.payerId)
              : null;
            const isSendingReminder = Boolean(sendingReminderKeys[reminderKey]);

            const payerFullName = edge.payer.fullName;
            const recipientFullName = edge.recipient.fullName;
            const peerName = isYouOwe
              ? recipientFullName
              : isOwedToYou
                ? payerFullName
                : `${payerFullName} → ${recipientFullName}`;
            const avatarName = isYouOwe ? recipientFullName : payerFullName;
            const formattedAmount = formatMinorUnits(
              edge.amountCents,
              edge.currency,
            );
            const amountDisplay = isYouOwe
              ? `-${formattedAmount}`
              : isOwedToYou
                ? `+${formattedAmount}`
                : formattedAmount;
            const secondaryLabel = isYouOwe
              ? `You owe · ${group.name}`
              : isOwedToYou
                ? `Owes you · ${group.name}`
                : `Suggested · ${group.name}`;

            return (
              <div
                key={`${edge.groupId}::${edge.payerId}::${edge.recipientId}`}
                data-testid={`mobile-peer-balance-row-${edge.groupId}-${edge.payerId}-${edge.recipientId}`}
                className="flex flex-col gap-2.5 rounded-panel border border-divider-soft bg-surface-pearl p-3"
              >
                <div className="flex min-w-0 items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <Avatar name={avatarName} size="md" />
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-xs font-semibold text-ink"
                        title={peerName}
                      >
                        {peerName}
                      </p>
                      <p className="truncate text-label-sm text-ink-muted-48">
                        {secondaryLabel}
                      </p>
                    </div>
                  </div>
                  <span
                    data-testid={`mobile-peer-balance-amount-${edge.payerId}-${edge.recipientId}`}
                    className={cn(
                      "shrink-0 whitespace-nowrap text-xs font-semibold tabular-nums",
                      isYouOwe
                        ? "text-danger"
                        : isOwedToYou
                          ? "text-emerald-800"
                          : "text-ink",
                    )}
                  >
                    {amountDisplay}
                  </span>
                </div>

                {(canRemind || canSettle) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {canRemind && (
                      <Button
                        id={`mobile-peer-remind-btn-${edge.groupId}-${edge.payerId}`}
                        type="button"
                        variant="secondary"
                        size="sm"
                        loading={isSendingReminder}
                        disabled={
                          Boolean(reminderCooldown) || isSendingReminder
                        }
                        aria-label={
                          reminderCooldown
                            ? `${formatCooldownLabel(reminderCooldown.remainingHours)} for ${payerFullName}`
                            : `Remind ${payerFullName}`
                        }
                        onClick={() =>
                          void handleSendSingleReminder(
                            edge.groupId,
                            edge.payerId,
                            payerFullName,
                            edge.amountCents,
                          )
                        }
                        className={cn(
                          "h-11 px-3 text-label-sm font-semibold whitespace-nowrap sm:h-9",
                          reminderCooldown
                            ? "text-ink-muted-48"
                            : "text-ink-muted-80",
                        )}
                      >
                        {reminderCooldown
                          ? formatCooldownLabel(reminderCooldown.remainingHours)
                          : "Remind"}
                      </Button>
                    )}
                    {canSettle && (
                      <Button
                        id={`mobile-peer-settle-btn-${edge.groupId}-${edge.payerId}-${edge.recipientId}`}
                        type="button"
                        variant="primary"
                        size="sm"
                        aria-label={
                          isYouOwe
                            ? `Settle ${formattedAmount} owed to ${recipientFullName}`
                            : `Record ${formattedAmount} settlement from ${payerFullName} to ${recipientFullName}`
                        }
                        onClick={() => onSettleEdge(edge)}
                        className="h-11 px-3 text-label-sm font-semibold whitespace-nowrap sm:h-9"
                      >
                        {isYouOwe ? "Settle now" : "Record"}
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </TabPanel>

      <DashboardMobileCategoriesTab
        active={activeTab === "categories"}
        isDesktop={isDesktop}
        kpi={kpi}
        cycleLabel={cycleLabel}
        cycleRangePill={cycleRangePill}
        buildNavHref={buildNavHref}
      />
    </Card>
  );
}
