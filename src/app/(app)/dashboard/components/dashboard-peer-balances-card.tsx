"use client";
import type { GroupMemberResource } from "@/dto/group-members";
import type { GroupResource } from "@/dto/groups";

import * as React from "react";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { ToastItemProps } from "@/components/ui/toast";
import { InfoTooltip } from "@/components/ui/info-tooltip";
import type { GroupDebtResource } from "@/dto/group-debts";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { cn } from "@/utils/cn";
import { formatMinorUnits } from "@/utils/money";
import { DashboardPendingSettlementsBanner } from "@/app/(app)/dashboard/components/dashboard-pending-settlements-banner";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  useDashboardMobileActions,
} from "@/app/(app)/dashboard/hooks/use-dashboard-mobile-actions";

export interface DashboardPeerBalancesCardProps {
  isDesktop?: boolean;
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
  activeLedgerGroup: {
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
  } | null;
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
  netSettlementCents: number;
  displayCurrency: string;
  initialReminderCooldowns: ReminderCooldownResource[];
  pendingSettlements?: SettlementResource[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onSettleEdge: (edge: GroupDebtResource) => void;
  onPushToast: (toast: Omit<ToastItemProps, "id">) => void;
  onRefresh: () => void;
}

export function DashboardPeerBalancesCard({
  isDesktop = true,
  currentUserId,
  scopedGroups,
  activeLedgerGroup,
  debtsByGroup,
  netSettlementCents,
  displayCurrency,
  initialReminderCooldowns,
  pendingSettlements = [],
  onSettlementConfirmed,
  onSettlementDismissed,
  onSettleEdge,
  onPushToast,
  onRefresh,
}: DashboardPeerBalancesCardProps) {
  const {
    sendingReminderKeys,
    pendingActionIds,
    getActiveCooldown,
    handleSendSingleReminder,
    handlePendingSettlementAction,
  } = useDashboardMobileActions({
    isDesktop,
    alwaysRunTimer: true,
    currentUserId,
    initialReminderCooldowns,
    onSettlementConfirmed,
    onSettlementDismissed,
    onPushToast,
    onRefresh,
  });

  const renderEdgeRow = (
    edge: GroupDebtResource,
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
    },
  ) => {
    const isYouOwe = edge.payerId === currentUserId;
    const isOwedToYou = edge.recipientId === currentUserId;
    const member = group.members.find((m) => m.userId === currentUserId);
    const userStatus = group.currentUserStatus ?? member?.status ?? null;
    const isActiveAdmin =
      userStatus === "ACTIVE" && group.currentUserRole === "ADMIN";
    const canSettle =
      group.status !== "ARCHIVED" && (isYouOwe || isOwedToYou || isActiveAdmin);
    const canRemind =
      group.status !== "ARCHIVED" && isOwedToYou && userStatus === "ACTIVE";
    const reminderKey = getReminderCooldownKey(edge.groupId, edge.payerId);
    const reminderCooldown = canRemind
      ? getActiveCooldown(edge.groupId, edge.payerId)
      : null;
    const isSendingReminder = Boolean(sendingReminderKeys[reminderKey]);

    const payerFullName = edge.payer.fullName;
    const recipientFullName = edge.recipient.fullName;
    const avatarName = isYouOwe ? recipientFullName : payerFullName;
    const isThirdPartyTransfer = !isYouOwe && !isOwedToYou;

    const secondaryLabel = isYouOwe
      ? `You owe · ${group.name}`
      : isOwedToYou
        ? `Owes you · ${group.name}`
        : `Suggested transfer · ${group.name}`;

    const amountDisplay = isYouOwe
      ? `-${formatMinorUnits(edge.amountCents, edge.currency)}`
      : isOwedToYou
        ? `+${formatMinorUnits(edge.amountCents, edge.currency)}`
        : formatMinorUnits(edge.amountCents, edge.currency);

    return (
      <div
        key={`${edge.groupId}::${edge.payerId}::${edge.recipientId}`}
        data-testid={`peer-balance-row-${edge.groupId}-${edge.payerId}-${edge.recipientId}`}
        className="flex flex-col gap-2.5 rounded-panel border border-hairline bg-canvas-parchment p-3 transition-colors hover:border-outline-variant sm:flex-row sm:items-center sm:justify-between sm:gap-3"
      >
        <div className="flex min-w-0 w-full items-center gap-3 sm:w-auto sm:flex-1">
          <Avatar name={avatarName} size="md" />
          <div className="min-w-0 flex-1">
            {isThirdPartyTransfer ? (
              <div className="flex min-w-0 items-center gap-1 text-body-sm font-semibold text-ink">
                <span className="min-w-0 truncate" title={payerFullName}>
                  {payerFullName}
                </span>
                <span className="shrink-0 text-ink-muted-48" aria-hidden="true">
                  →
                </span>
                <span className="min-w-0 truncate" title={recipientFullName}>
                  {recipientFullName}
                </span>
              </div>
            ) : (
              <span
                className="block truncate text-body-sm font-semibold text-ink"
                title={isYouOwe ? recipientFullName : payerFullName}
              >
                {isYouOwe ? recipientFullName : payerFullName}
              </span>
            )}
            <span
              className={`block truncate text-xs ${
                isYouOwe ? "text-danger" : "text-ink-muted-48"
              }`}
            >
              {secondaryLabel}
            </span>
          </div>
        </div>

        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:shrink-0 sm:justify-end">
          <span
            data-testid={`peer-balance-amount-${edge.payerId}-${edge.recipientId}`}
            className={`shrink-0 whitespace-nowrap text-body-sm font-semibold tabular-nums ${
              isYouOwe
                ? "text-danger"
                : isOwedToYou
                  ? "text-emerald-800"
                  : "text-ink"
            }`}
          >
            {amountDisplay}
          </span>
          {(canRemind || canSettle) && (
            <div className="flex flex-wrap items-center gap-2">
              {canRemind && (
                <Button
                  id={`remind-peer-btn-${edge.groupId}-${edge.payerId}`}
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid={`remind-peer-btn-${edge.groupId}-${edge.payerId}`}
                  loading={isSendingReminder}
                  disabled={Boolean(reminderCooldown) || isSendingReminder}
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
                    "h-11 px-3 text-xs whitespace-nowrap sm:h-8",
                    reminderCooldown ? "text-ink-muted-48" : "text-primary",
                  )}
                >
                  {reminderCooldown
                    ? formatCooldownLabel(reminderCooldown.remainingHours)
                    : "Remind"}
                </Button>
              )}
              {canSettle && (
                <Button
                  id={`settle-peer-btn-${edge.groupId}-${edge.recipientId}`}
                  type="button"
                  variant={isYouOwe ? "primary" : "secondary"}
                  size="sm"
                  aria-label={isYouOwe ? "Settle now" : "Settle"}
                  data-testid={`settle-peer-btn-${edge.groupId}-${edge.recipientId}`}
                  onClick={() => onSettleEdge(edge)}
                  className="h-11 px-3 text-xs whitespace-nowrap sm:h-8"
                >
                  {isYouOwe ? "Settle now" : "Settle"}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <Card
      variant="section"
      padding="md"
      data-testid={isDesktop ? "peer-balances-card" : undefined}
      data-tour="peer-balances"
      className="flex flex-col justify-between gap-4 lg:col-span-5"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5">
              <h2 className="text-headline-md font-semibold tracking-tight text-ink">
                Peer Balances
              </h2>
              <InfoTooltip
                label="About Simplified Peer Balances"
                content="LedgerSplit minimizes the number of transfers by netting overlapping balances across shared group members."
                align="end"
              />
            </div>
            <p className="text-body-sm text-ink-muted-48">
              {activeLedgerGroup
                ? `Active settlements in ${activeLedgerGroup.name}`
                : "Active settlements across all groups"}
            </p>
          </div>
        </div>

        <div data-testid="peer-balances-list" className="flex flex-col gap-2.5">
          <DashboardPendingSettlementsBanner
            variant="desktop"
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
              className="max-w-none rounded-panel border border-hairline bg-surface-pearl p-4"
            />
          ) : activeLedgerGroup ? (
            debtsByGroup[0]?.edges.length === 0 ? (
              <EmptyState
                title="No open peer transfers"
                description={`No open peer transfers in ${activeLedgerGroup.name}.`}
                className="max-w-none rounded-panel border border-hairline bg-surface-pearl p-4"
              />
            ) : (
              debtsByGroup[0].edges.map((edge) =>
                renderEdgeRow(edge, activeLedgerGroup),
              )
            )
          ) : (
            debtsByGroup.map(({ group, edges }) => (
              <div
                key={group.id}
                data-testid={`peer-balance-group-${group.id}`}
                className="flex flex-col gap-2 rounded-panel border border-hairline bg-canvas p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-body-sm font-semibold text-ink">
                      {group.name}
                    </span>
                    <Badge tone="neutral" size="sm">
                      {group.baseCurrency}
                    </Badge>
                  </div>
                </div>
                {edges.length === 0 ? (
                  <EmptyState
                    title="No open peer transfers"
                    description="All balances in this group are settled."
                    className="py-2"
                  />
                ) : (
                  <div className="flex flex-col gap-2">
                    {edges.map((edge) => renderEdgeRow(edge, group))}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <div
        data-testid="overall-net-settlement"
        className="flex flex-wrap items-center justify-between gap-2 rounded-panel border border-hairline bg-surface-pearl p-3"
      >
        <span className="text-xs font-medium text-ink-muted-48">
          Overall Net Settlement
        </span>
        <span
          className={cn(
            "text-body-sm font-bold tabular-nums",
            netSettlementCents > 0
              ? "text-emerald-800"
              : netSettlementCents < 0
                ? "text-danger"
                : "text-ink",
          )}
        >
          {netSettlementCents > 0
            ? `${formatMinorUnits(netSettlementCents, displayCurrency, { showPlus: true })} in your favor`
            : netSettlementCents < 0
              ? `${formatMinorUnits(netSettlementCents, displayCurrency)} net you owe`
              : `${formatMinorUnits(0, displayCurrency)} net balance`}
        </span>
      </div>
    </Card>
  );
}
