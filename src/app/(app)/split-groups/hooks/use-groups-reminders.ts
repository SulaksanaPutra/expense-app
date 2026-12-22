"use client";
import { groupKeys } from "@/utils/query-keys";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import type {
  ReminderCooldownResource,
  SendReminderResource,
} from "@/dto/reminders";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  REMINDER_COOLDOWN_MS,
} from "@/app/(app)/split-groups/utils/group-ui-helpers";
import { parseJsonSafe, fetchResponse } from "@/utils/http";

export function useGroupsReminders({
  initialReminderCooldowns,
  pushToast,
}: {
  initialReminderCooldowns?: ReminderCooldownResource[];
  pushToast: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [cooldownOverrides, setCooldownOverrides] = React.useState<
    Record<string, ReminderCooldownResource>
  >({});
  const [sendingReminderKeys, setSendingReminderKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [initialNowMs] = React.useState(() => Date.now());
  const inFlightReminderKeysRef = React.useRef<Set<string>>(new Set());

  const cooldownMap = React.useMemo(() => {
    const map: Record<string, ReminderCooldownResource> = {};
    for (const item of initialReminderCooldowns ?? []) {
      map[getReminderCooldownKey(item.groupId, item.debtorId)] = item;
    }
    for (const [key, item] of Object.entries(cooldownOverrides)) {
      map[key] = item;
    }
    return map;
  }, [cooldownOverrides, initialReminderCooldowns]);

  const { data: nowTickMs, isLoading } = useQuery<number>({
    queryKey: groupKeys.remindersClock(),
    queryFn: () => Date.now(),
    initialData: initialNowMs,
    refetchInterval: (query) => {
      const tick = query.state.data ?? Date.now();
      const anyActive = Object.values(cooldownMap).some((info) => {
        const nextAllowedMs = Date.parse(info.nextAllowedAt);
        return Number.isFinite(nextAllowedMs) && nextAllowedMs > tick;
      });
      return anyActive ? 60_000 : false;
    },
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
    staleTime: Infinity,
  });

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

  const handleSendMemberReminder = React.useCallback(
    async (
      group: ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      },
      member: ReturnType<typeof composeSplitGroupViewModel>["members"][number],
    ) => {
      const key = getReminderCooldownKey(group.id, member.userId);
      if (
        inFlightReminderKeysRef.current.has(key) ||
        sendingReminderKeys[key]
      ) {
        return;
      }

      inFlightReminderKeysRef.current.add(key);
      setSendingReminderKeys((prev) => ({ ...prev, [key]: true }));
      try {
        const response = await fetchResponse("/api/reminders", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            groupId: group.id,
            debtorId: member.userId,
            amountCents: Math.abs(member.balanceCents) || undefined,
          }),
        });
        const payload = await parseJsonSafe<{
          data?: SendReminderResource;
          error?: string;
          details?: {
            cooldown?: ReminderCooldownResource;
            remainingHours?: number;
            nextAllowedAt?: string;
            lastSentAt?: string;
          };
        }>(response, {}, "use-groups-reminders:send");

        if (response.status === 429) {
          const details = payload.details;
          const remainingHours = Math.max(
            1,
            Math.trunc(
              details?.cooldown?.remainingHours ??
                details?.remainingHours ??
                24,
            ),
          );
          const now = Date.now();
          const cooldown: ReminderCooldownResource = details?.cooldown ?? {
            groupId: group.id,
            debtorId: member.userId,
            creditorId: "",
            channel: "PUSH",
            sentAt: details?.lastSentAt ?? new Date(now).toISOString(),
            nextAllowedAt:
              details?.nextAllowedAt ??
              new Date(
                now +
                  Math.min(REMINDER_COOLDOWN_MS, remainingHours * 3_600_000),
              ).toISOString(),
            remainingMs: remainingHours * 3_600_000,
            remainingHours,
          };
          setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
          pushToast({
            tone: "warning",
            title: "Reminder cooldown active",
            description:
              payload.error ||
              `${member.user.fullName}: ${formatCooldownLabel(cooldown.remainingHours)}.`,
          });
          return;
        }

        if (!response.ok || !payload.data) {
          pushToast({
            tone: "error",
            title: "Could not send reminder",
            description: payload.error || "Unable to send settlement reminder.",
          });
          return;
        }

        const reminderData = payload.data;
        const now = Date.now();
        const cooldown: ReminderCooldownResource = reminderData.cooldown ?? {
          groupId: group.id,
          debtorId: member.userId,
          creditorId: "",
          channel: reminderData.channel ?? "PUSH",
          sentAt: new Date(now).toISOString(),
          nextAllowedAt: new Date(now + REMINDER_COOLDOWN_MS).toISOString(),
          remainingMs: REMINDER_COOLDOWN_MS,
          remainingHours: 24,
        };
        setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
        queryClient.setQueryData(groupKeys.remindersClock(), Date.now());

        const viaSms = reminderData.channel === "SMS";
        pushToast({
          tone: "success",
          title: viaSms ? "SMS reminder sent" : "Push reminder sent",
          description: viaSms
            ? `Dispatched SMS and in-app nudge to ${member.user.fullName}.`
            : `Sent Push/in-app settlement reminder to ${member.user.fullName}.`,
        });
        router.refresh();
      } catch (err) {
        pushToast({
          tone: "error",
          title: "Network error",
          description:
            err instanceof Error
              ? err.message
              : "Unable to send settlement reminder right now.",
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
    [pushToast, queryClient, router, sendingReminderKeys],
  );

  return {
    isLoading,
    sendingReminderKeys,
    getActiveCooldown,
    handleSendMemberReminder,
  };
}
