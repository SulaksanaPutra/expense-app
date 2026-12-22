"use client";

import {
  extractApiErrorMessage,
  fetchResponse,
  parseJsonSafe,
} from "@/utils/http";
import * as React from "react";
import type { ToastItemProps } from "@/components/ui/toast";
import type {
  ReminderCooldownResource,
  SendReminderResource as SendReminderOutput,
} from "@/dto/reminders";
import type { SettlementResource } from "@/dto/settlements";
import { formatMinorUnits } from "@/utils/money";

export const REMINDER_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function getReminderCooldownKey(
  groupId: string,
  debtorId: string,
): string {
  return `${groupId}::${debtorId}`;
}

export function formatCooldownLabel(remainingHours: number): string {
  const safeHours = Math.max(1, Math.trunc(remainingHours));
  return `Reminded · ${safeHours}h left`;
}

const noopSubscribe = () => () => {};

function createMinuteClockStore() {
  let now = Date.now();
  let timerId: number | null = null;
  const listeners = new Set<() => void>();

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      if (timerId === null && typeof window !== "undefined") {
        timerId = window.setInterval(() => {
          now = Date.now();
          notify();
        }, 60_000);
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && timerId !== null) {
          window.clearInterval(timerId);
          timerId = null;
        }
      };
    },
    getSnapshot: () => now,
    bump: () => {
      now = Date.now();
      notify();
    },
  };
}

export function useDashboardMobileActions({
  isDesktop,
  alwaysRunTimer = false,
  currentUserId,
  initialReminderCooldowns,
  onSettlementConfirmed,
  onSettlementDismissed,
  onPushToast,
  onRefresh,
}: {
  isDesktop: boolean;
  alwaysRunTimer?: boolean;
  currentUserId: string;
  initialReminderCooldowns: ReminderCooldownResource[];
  onSettlementConfirmed?: (settlementId: string) => void;
  onSettlementDismissed?: (settlementId: string) => void;
  onPushToast: (toast: Omit<ToastItemProps, "id">) => void;
  onRefresh: () => void;
}) {
  const [cooldownOverrides, setCooldownOverrides] = React.useState<
    Record<string, ReminderCooldownResource>
  >({});
  const [sendingReminderKeys, setSendingReminderKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [pendingActionIds, setPendingActionIds] = React.useState<
    Record<string, boolean>
  >({});
  const [clockStore] = React.useState(createMinuteClockStore);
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

  const currentNow = clockStore.getSnapshot();
  const shouldTick =
    (alwaysRunTimer || !isDesktop) &&
    Object.values(cooldownMap).some((info) => {
      const nextAllowedMs = Date.parse(info.nextAllowedAt);
      return Number.isFinite(nextAllowedMs) && nextAllowedMs > currentNow;
    });

  const nowTickMs = React.useSyncExternalStore(
    shouldTick ? clockStore.subscribe : noopSubscribe,
    clockStore.getSnapshot,
    clockStore.getSnapshot,
  );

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
        const response = await fetchResponse("/api/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId,
            debtorId,
            amountCents,
          }),
        });
        const payload = await parseJsonSafe<{
          data?: SendReminderOutput;
          error?: string;
          details?: {
            cooldown?: ReminderCooldownResource;
            remainingHours?: number;
            nextAllowedAt?: string;
            lastSentAt?: string;
          };
        }>(response, {});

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
            description: extractApiErrorMessage(
              payload,
              `${debtorName}: ${formatCooldownLabel(cooldown.remainingHours)}.`,
            ),
          });
          return;
        }

        if (!response.ok || !payload.data) {
          onPushToast({
            tone: "error",
            title: "Could not send reminder",
            description: extractApiErrorMessage(
              payload,
              "Unable to send settlement reminder.",
            ),
          });
          return;
        }

        const cooldown =
          payload.data.cooldown ??
          buildCooldownFromErrorDetails(groupId, debtorId, {
            remainingHours: 24,
          });
        setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
        clockStore.bump();

        const viaSms = payload.data.channel === "SMS";
        onPushToast({
          tone: "success",
          title: viaSms ? "SMS reminder sent" : "Push reminder sent",
          description: viaSms
            ? `Dispatched SMS and in-app nudge to ${debtorName}.`
            : `Sent Push/in-app settlement reminder to ${debtorName}.`,
        });
        onRefresh();
      } catch (err) {
        onPushToast({
          tone: "error",
          title: "Network error",
          description:
            err instanceof Error && err.message
              ? err.message
              : "Unable to send settlement reminder right now.",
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
      clockStore,
      onPushToast,
      onRefresh,
      sendingReminderKeys,
    ],
  );

  const handlePendingSettlementAction = React.useCallback(
    async (settlement: SettlementResource, action: "confirm" | "dismiss") => {
      if (
        pendingActionRefs.current.has(settlement.id) ||
        pendingActionIds[settlement.id]
      ) {
        return;
      }
      pendingActionRefs.current.add(settlement.id);
      setPendingActionIds((prev) => ({ ...prev, [settlement.id]: true }));
      try {
        const encodedId = encodeURIComponent(settlement.id);
        const encodedGroupId = encodeURIComponent(settlement.groupId);
        const url =
          action === "confirm"
            ? `/api/settlements/${encodedId}/confirm`
            : `/api/settlements/${encodedId}?groupId=${encodedGroupId}`;
        const response = await fetchResponse(url, {
          method: action === "confirm" ? "POST" : "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ groupId: settlement.groupId }),
        });
        const payload = await parseJsonSafe<{
          data?: unknown;
          error?: string;
        }>(response, {});
        if (!response.ok || !payload.data) {
          onPushToast({
            tone: "error",
            title:
              action === "confirm"
                ? "Could not confirm payment"
                : "Could not dismiss payment",
            description: extractApiErrorMessage(
              payload,
              "Unable to update settlement status.",
            ),
          });
          return;
        }
        if (action === "confirm") {
          onSettlementConfirmed?.(settlement.id);
          onPushToast({
            tone: "success",
            title: "Payment confirmed",
            description: `Confirmed ${formatMinorUnits(settlement.amountCents, settlement.currency)} settlement.`,
          });
        } else {
          onSettlementDismissed?.(settlement.id);
          onPushToast({
            tone: "info",
            title: "Pending settlement cancelled",
            description: "Removed unconfirmed settlement record.",
          });
        }
        onRefresh();
      } catch (err) {
        onPushToast({
          tone: "error",
          title: "Network error",
          description:
            err instanceof Error && err.message
              ? err.message
              : "Unable to update settlement right now.",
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
