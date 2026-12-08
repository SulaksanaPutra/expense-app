"use client";

import * as React from "react";
import type { ToastItem } from "@/components/ui";
import type { ReminderCooldownResource, SendReminderOutput } from "@/dto/groups";
import type { ExpenseSettlementRecord } from "@/utils/expense-ledger";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  REMINDER_COOLDOWN_MS,
} from "@/utils/group-helpers";
import { formatMinorUnits } from "@/utils/money";

export interface UseDashboardMobileActionsParams {
  isDesktop: boolean;
  currentUserId: string;
  initialReminderCooldowns: ReminderCooldownResource[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onPushToast: (toast: Omit<ToastItem, "id">) => void;
  onRefresh: () => void;
}

export function useDashboardMobileActions({
  isDesktop,
  currentUserId,
  initialReminderCooldowns,
  onSettlementConfirmed,
  onSettlementDismissed,
  onPushToast,
  onRefresh,
}: UseDashboardMobileActionsParams) {
  const [cooldownOverrides, setCooldownOverrides] = React.useState<
    Record<string, ReminderCooldownResource>
  >({});
  const [sendingReminderKeys, setSendingReminderKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [pendingActionIds, setPendingActionIds] = React.useState<
    Record<string, boolean>
  >({});
  const [nowTickMs, setNowTickMs] = React.useState(() => Date.now());
  const sendingReminderRefs = React.useRef<Set<string>>(new Set());
  const pendingActionRefs = React.useRef<Set<string>>(new Set());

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

  const hasActiveCooldown = React.useMemo(() => {
    const now = nowTickMs;
    return Object.values(cooldownMap).some((info) => {
      const nextAllowedMs = Date.parse(info.nextAllowedAt);
      return Number.isFinite(nextAllowedMs) && nextAllowedMs > now;
    });
  }, [cooldownMap, nowTickMs]);

  React.useEffect(() => {
    if (isDesktop || !hasActiveCooldown) return;
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [hasActiveCooldown, isDesktop]);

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
          new Date(
            now + Math.min(REMINDER_COOLDOWN_MS, remainingMs),
          ).toISOString(),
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
      if (sendingReminderRefs.current.has(key) || sendingReminderKeys[key]) {
        return;
      }

      sendingReminderRefs.current.add(key);
      setSendingReminderKeys((prev) => ({ ...prev, [key]: true }));
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(groupId)}/reminders`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              debtorId,
              amountCents,
            }),
          },
        );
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
            description:
              payload.error || "Unable to send settlement reminder.",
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
        sendingReminderRefs.current.delete(key);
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
      settlement: ExpenseSettlementRecord,
      action: "confirm" | "dismiss",
    ) => {
      if (
        pendingActionRefs.current.has(settlement.id) ||
        pendingActionIds[settlement.id]
      ) {
        return;
      }
      pendingActionRefs.current.add(settlement.id);
      setPendingActionIds((prev) => ({ ...prev, [settlement.id]: true }));
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(settlement.groupId)}/settlements/${encodeURIComponent(settlement.id)}`,
          {
            method: action === "confirm" ? "PATCH" : "DELETE",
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
        pendingActionRefs.current.delete(settlement.id);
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

  return {
    sendingReminderKeys,
    pendingActionIds,
    getActiveCooldown,
    handleSendSingleReminder,
    handlePendingSettlementAction,
  };
}
