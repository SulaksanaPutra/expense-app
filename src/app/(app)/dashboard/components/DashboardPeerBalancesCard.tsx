"use client";

import * as React from "react";
import { Avatar, Badge, Button, Card } from "@/components/ui";
import type { ToastItem } from "@/components/ui";
import { InfoTooltip } from "@/components/ui/InfoTooltip";
import { cn } from "@/utils/cn";
import type { SimplifiedDebtResource } from "@/dto/expenses";
import type {
  ReminderCooldownResource,
  SendReminderResource as SendReminderOutput,
} from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnits } from "@/utils/money";
import type { LedgerGroupSummary } from "./useDashboardLedger";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  REMINDER_COOLDOWN_MS,
} from "./useDashboardMobileActions";

export interface DashboardPeerBalancesCardProps {
  isDesktop?: boolean;
  currentUserId: string;
  scopedGroups: LedgerGroupSummary[];
  activeLedgerGroup: LedgerGroupSummary | null;
  debtsByGroup: Array<{ group: LedgerGroupSummary; edges: SimplifiedDebtResource[] }>;
  netSettlementCents: number;
  displayCurrency: string;
  initialReminderCooldowns: ReminderCooldownResource[];
  pendingSettlements?: SettlementResource[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onSettleEdge: (edge: SimplifiedDebtResource) => void;
  onPushToast: (toast: Omit<ToastItem, "id">) => void;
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
  const [cooldownOverrides, setCooldownOverrides] = React.useState<
    Record<string, ReminderCooldownResource>
  >({});
  const [sendingReminderKeys, setSendingReminderKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [pendingActionIds, setPendingActionIds] = React.useState<
    Record<string, boolean>
  >({});
  const inFlightReminderKeysRef = React.useRef<Set<string>>(new Set());
  const inFlightSettlementIdsRef = React.useRef<Set<string>>(new Set());
  const [nowTickMs, setNowTickMs] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const cooldownMap = React.useMemo(() => {
    const map: Record<string, ReminderCooldownResource> = {};
    for (const item of initialReminderCooldowns) {
      map[getReminderCooldownKey(item.groupId, item.debtorId)] = item;
    }
    for (const [key, item] of Object.entries(cooldownOverrides)) {
      map[key] = item;
    }
    return map;
  }, [cooldownOverrides, initialReminderCooldowns]);

  const getActiveCooldown = React.useCallback(
    (groupId: string, debtorId: string): ReminderCooldownResource | null => {
      const key = getReminderCooldownKey(groupId, debtorId);
      const info = cooldownMap[key];
      if (!info) return null;
      const nextAllowedMs = Date.parse(info.nextAllowedAt);
      if (!Number.isFinite(nextAllowedMs) || nextAllowedMs <= nowTickMs) {
        return null;
      }
      const remainingMs = nextAllowedMs - nowTickMs;
      const remainingHours = Math.max(1, Math.ceil(remainingMs / 3_600_000));
      return {
        ...info,
        remainingMs,
        remainingHours,
      };
    },
    [cooldownMap, nowTickMs],
  );

  const buildCooldownFromErrorDetails = React.useCallback(
    (
      groupId: string,
      debtorId: string,
      details?: {
        cooldown?: ReminderCooldownResource;
        remainingHours?: number;
        nextAllowedAt?: string;
        lastSentAt?: string;
      },
    ): ReminderCooldownResource => {
      if (details?.cooldown) return details.cooldown;
      const remainingHours = Math.max(
        1,
        Math.trunc(details?.remainingHours ?? 24),
      );
      const remainingMs = remainingHours * 3_600_000;
      const now = Date.now();
      return {
        groupId,
        debtorId,
        creditorId: currentUserId,
        channel: "PUSH",
        sentAt: details?.lastSentAt ?? new Date(now).toISOString(),
        nextAllowedAt:
          details?.nextAllowedAt ??
          new Date(now + Math.min(REMINDER_COOLDOWN_MS, remainingMs)).toISOString(),
        remainingMs,
        remainingHours,
      };
    },
    [currentUserId],
  );

  const handleSendSingleReminder = React.useCallback(
    async (
      groupId: string,
      debtorId: string,
      debtorName: string,
      amountCents: number,
    ) => {
      const key = getReminderCooldownKey(groupId, debtorId);
      if (inFlightReminderKeysRef.current.has(key) || sendingReminderKeys[key]) {
        return;
      }

      inFlightReminderKeysRef.current.add(key);
      setSendingReminderKeys((prev) => ({ ...prev, [key]: true }));
      try {
        const response = await fetch("/api/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId,
            debtorId,
            amountCents,
          }),
        });
        const payload = (await response.json()) as {
          data?: SendReminderOutput;
          error?: string;
          details?: {
            cooldown?: ReminderCooldownResource;
            remainingHours?: number;
            nextAllowedAt?: string;
            lastSentAt?: string;
          };
        };

        if (response.status === 429) {
          const cooldown = buildCooldownFromErrorDetails(
            groupId,
            debtorId,
            payload.details,
          );
          setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
          onPushToast({
            tone: "warning",
            title: "Reminder cooldown active",
            description:
              payload.error ||
              `${debtorName}: ${formatCooldownLabel(cooldown.remainingHours)}.`,
          });
          return;
        }

        if (!response.ok || !payload.data) {
          onPushToast({
            tone: "error",
            title: "Could not send reminder",
            description: payload.error || "Unable to send settlement reminder.",
          });
          return;
        }

        const cooldown =
          payload.data.cooldown ??
          buildCooldownFromErrorDetails(groupId, debtorId, {
            remainingHours: 24,
          });
        setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
        setNowTickMs(Date.now());

        const viaSms = payload.data.channel === "SMS";
        onPushToast({
          tone: "success",
          title: viaSms ? "SMS reminder sent" : "Push reminder sent",
          description: viaSms
            ? `Dispatched SMS and in-app nudge to ${debtorName}.`
            : `Sent Push/in-app settlement reminder to ${debtorName}.`,
        });
        onRefresh();
      } catch {
        onPushToast({
          tone: "error",
          title: "Network error",
          description: "Unable to send settlement reminder right now.",
        });
      } finally {
        inFlightReminderKeysRef.current.delete(key);
        setSendingReminderKeys((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    },
    [
      buildCooldownFromErrorDetails,
      onPushToast,
      onRefresh,
      sendingReminderKeys,
    ],
  );

  const handlePendingSettlementAction = React.useCallback(
    async (
      settlement: SettlementResource,
      action: "confirm" | "dismiss",
    ) => {
      if (
        inFlightSettlementIdsRef.current.has(settlement.id) ||
        pendingActionIds[settlement.id]
      ) {
        return;
      }
      inFlightSettlementIdsRef.current.add(settlement.id);
      setPendingActionIds((prev) => ({ ...prev, [settlement.id]: true }));
      try {
        const response = await fetch(
          `/api/settlements/${encodeURIComponent(settlement.id)}?groupId=${encodeURIComponent(settlement.groupId)}`,
          {
            method: action === "confirm" ? "PATCH" : "DELETE",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ groupId: settlement.groupId }),
          },
        );
        const payload = (await response.json()) as {
          data?: unknown;
          error?: string;
        };
        if (!response.ok || !payload.data) {
          onPushToast({
            tone: "error",
            title:
              action === "confirm"
                ? "Could not confirm settlement"
                : "Could not dismiss settlement",
            description: payload.error || "Please try again.",
          });
          return;
        }
        if (action === "confirm") {
          onSettlementConfirmed?.(settlement.id);
          onPushToast({
            tone: "success",
            title: "Settlement confirmed",
            description: `Confirmed ${formatMinorUnits(settlement.amountCents, settlement.currency)} payment.`,
          });
        } else {
          onSettlementDismissed?.(settlement.id);
          onPushToast({
            tone: "info",
            title: "Pending settlement removed",
            description: `Dismissed ${formatMinorUnits(settlement.amountCents, settlement.currency)} pending payment.`,
          });
        }
        onRefresh();
      } catch {
        onPushToast({
          tone: "error",
          title: "Network error",
          description: "Unable to update settlement right now.",
        });
      } finally {
        inFlightSettlementIdsRef.current.delete(settlement.id);
        setPendingActionIds((prev) => {
          const next = { ...prev };
          delete next[settlement.id];
          return next;
        });
      }
    },
    [
      onPushToast,
      onRefresh,
      onSettlementConfirmed,
      onSettlementDismissed,
      pendingActionIds,
    ],
  );

  const renderEdgeRow = (
    edge: SimplifiedDebtResource,
    group: LedgerGroupSummary,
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

    const avatarName = isYouOwe
      ? edge.recipientName
      : isOwedToYou
        ? edge.payerName
        : edge.payerName;

    const isThirdPartyTransfer = !isYouOwe && !isOwedToYou;

    const secondaryLabel = isYouOwe
      ? `You owe · ${edge.groupName}`
      : isOwedToYou
        ? `Owes you · ${edge.groupName}`
        : `Suggested transfer · ${edge.groupName}`;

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
                <span className="min-w-0 truncate" title={edge.payerName}>
                  {edge.payerName}
                </span>
                <span className="shrink-0 text-ink-muted-48" aria-hidden="true">
                  →
                </span>
                <span className="min-w-0 truncate" title={edge.recipientName}>
                  {edge.recipientName}
                </span>
              </div>
            ) : (
              <span
                className="block truncate text-body-sm font-semibold text-ink"
                title={isYouOwe ? edge.recipientName : edge.payerName}
              >
                {isYouOwe ? edge.recipientName : edge.payerName}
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
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-testid={`remind-peer-btn-${edge.groupId}-${edge.payerId}`}
                  loading={isSendingReminder}
                  disabled={Boolean(reminderCooldown) || isSendingReminder}
                  aria-label={
                    reminderCooldown
                      ? `${formatCooldownLabel(reminderCooldown.remainingHours)} for ${edge.payerName}`
                      : `Remind ${edge.payerName}`
                  }
                  onClick={() =>
                    void handleSendSingleReminder(
                      edge.groupId,
                      edge.payerId,
                      edge.payerName,
                      edge.amountCents,
                    )
                  }
                  className={cn(
                    "h-9 px-3 text-xs whitespace-nowrap sm:h-8",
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
                  type="button"
                  variant={isYouOwe ? "primary" : "secondary"}
                  size="sm"
                  data-testid={`settle-peer-btn-${edge.groupId}-${edge.recipientId}`}
                  onClick={() => onSettleEdge(edge)}
                  className="h-9 px-3 text-xs whitespace-nowrap sm:h-8"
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

        <div
          data-testid="peer-balances-list"
          className="flex flex-col gap-2.5"
        >
          {pendingSettlements.length > 0 && (
            <div
              data-testid="pending-settlements-section"
              className="flex flex-col gap-2 rounded-panel border border-amber-200 bg-amber-50/70 p-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-wide text-amber-900">
                  Pending Confirmation ({pendingSettlements.length})
                </span>
              </div>
              {pendingSettlements.map((settlement) => {
                const group = scopedGroups.find(
                  (g) => g.id === settlement.groupId,
                );
                const payerName =
                  settlement.payerId === currentUserId
                    ? "You"
                    : (group?.members.find((m) => m.userId === settlement.payerId)
                        ?.name ?? "Member");
                const recipientName =
                  settlement.recipientId === currentUserId
                    ? "You"
                    : (group?.members.find(
                        (m) => m.userId === settlement.recipientId,
                      )?.name ?? "Member");
                const isRecipient = settlement.recipientId === currentUserId;
                const isPayer = settlement.payerId === currentUserId;
                const currentMember = group?.members.find(
                  (m) => m.userId === currentUserId,
                );
                const isActiveAdmin =
                  (group?.currentUserStatus ?? currentMember?.status) ===
                    "ACTIVE" && group?.currentUserRole === "ADMIN";
                const canConfirm = isRecipient || isActiveAdmin;
                const canDismiss = canConfirm || isPayer;
                const isBusy = Boolean(pendingActionIds[settlement.id]);

                return (
                  <div
                    key={settlement.id}
                    data-testid={`pending-settlement-row-${settlement.id}`}
                    className="flex flex-col gap-2 rounded-panel border border-amber-200/80 bg-canvas p-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-body-sm font-semibold text-ink">
                        {payerName} → {recipientName}
                      </div>
                      <div className="flex min-w-0 items-center gap-1 text-xs text-ink-muted-48">
                        <span className="shrink-0 whitespace-nowrap font-medium tabular-nums text-ink">
                          {formatMinorUnits(
                            settlement.amountCents,
                            settlement.currency,
                          )}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 truncate">
                          {group?.name ?? "Split Group"}
                        </span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                      {!canConfirm && (
                        <Badge tone="warning" size="sm">
                          Awaiting confirmation
                        </Badge>
                      )}
                      {canConfirm && (
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          loading={isBusy}
                          disabled={isBusy}
                          data-testid={`confirm-settlement-btn-${settlement.id}`}
                          onClick={() =>
                            void handlePendingSettlementAction(
                              settlement,
                              "confirm",
                            )
                          }
                          className="h-7 px-2.5 text-xs"
                        >
                          Confirm
                        </Button>
                      )}
                      {canDismiss && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          data-testid={`dismiss-settlement-btn-${settlement.id}`}
                          onClick={() =>
                            void handlePendingSettlementAction(
                              settlement,
                              "dismiss",
                            )
                          }
                          className="h-7 px-2 text-xs text-ink-muted-48 hover:text-ink"
                        >
                          {canConfirm ? "Dismiss" : "Cancel"}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {scopedGroups.length === 0 ? (
            <div className="rounded-panel border border-hairline bg-surface-pearl p-4 text-body-sm text-ink-muted-48">
              Create or join a split group to track peer balances.
            </div>
          ) : activeLedgerGroup ? (
            debtsByGroup[0]?.edges.length === 0 ? (
              <div className="rounded-panel border border-hairline bg-surface-pearl p-4 text-body-sm text-ink-muted-48">
                No open peer transfers in {activeLedgerGroup.name}.
              </div>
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
                  <p className="text-xs text-ink-muted-48">
                    No open peer transfers.
                  </p>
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
