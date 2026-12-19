"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { ReminderCooldownResource } from "@/dto/reminders";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/utils/notifications";
import { useGroupsData } from "./use-groups-data";

export function useGroupsState({
  initialData,
  cycle,
  activeGroupId,
  currentUserId,
  inspectedArchivedId,
}: {
  initialData: {
    activeGroups: Array<
      ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      }
    >;
    archivedGroups: Array<
      ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      }
    >;
    cycleSlug: string;
    reminderCooldowns: ReminderCooldownResource[];
    defaultCurrency?: string;
    loadError: string | null;
  };
  cycle: string;
  activeGroupId: string | null;
  currentUserId?: string;
  inspectedArchivedId: string | null;
}) {
  const [createdGroups, setCreatedGroups] = React.useState<
    (ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    })[]
  >([]);
  const [departedGroupIds, setDepartedGroupIds] = React.useState<string[]>([]);
  const [groupOverrides, setGroupOverrides] = React.useState<
    Record<
      string,
      Partial<
        ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        }
      >
    >
  >({});

  const { serverData, refreshError, reload } = useGroupsData({
    cycle,
    initialCycleSlug: initialData.cycleSlug,
    currentUserId,
  });

  const subscribeRealtime = React.useCallback(
    (onStoreChange: () => void) => {
      if (typeof window === "undefined") return () => {};
      const handleRealtimeChange = (event: Event) => {
        const detail = (
          event as CustomEvent<{
            table?: string;
            eventType?: string;
            newRow?: Record<string, unknown> | null;
            oldRow?: Record<string, unknown> | null;
          }>
        ).detail;
        if (!detail) return;
        if (detail.table === "groups" || detail.table === "group_members") {
          const groupId =
            (typeof detail.newRow?.group_id === "string" &&
              detail.newRow.group_id) ||
            (typeof detail.newRow?.id === "string" && detail.newRow.id) ||
            (typeof detail.oldRow?.group_id === "string" &&
              detail.oldRow.group_id) ||
            (typeof detail.oldRow?.id === "string" && detail.oldRow.id) ||
            null;
          if (groupId) {
            setGroupOverrides((prev) => {
              if (!(groupId in prev)) return prev;
              const next = { ...prev };
              delete next[groupId];
              return next;
            });
          }
          reload();
          onStoreChange();
        }
      };
      window.addEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
      return () =>
        window.removeEventListener(
          REALTIME_LEDGER_CHANGE_EVENT,
          handleRealtimeChange,
        );
    },
    [reload],
  );

  React.useSyncExternalStore(
    subscribeRealtime,
    () => 0,
    () => 0,
  );

  const effectiveActiveSource =
    serverData && serverData.cycleSlug === cycle
      ? serverData.activeGroups
      : initialData.activeGroups;
  const effectiveArchivedSource =
    serverData && serverData.cycleSlug === cycle
      ? serverData.archivedGroups
      : initialData.archivedGroups;
  const effectiveCooldownsSource =
    serverData && serverData.cycleSlug === cycle
      ? serverData.reminderCooldowns
      : initialData.reminderCooldowns;

  const allGroups = React.useMemo(() => {
    const departedSet = new Set(departedGroupIds);
    const baseCombined = [...effectiveActiveSource, ...effectiveArchivedSource];
    const incomingIds = new Set(baseCombined.map((g) => g.id));
    const pendingLocal = createdGroups.filter((g) => !incomingIds.has(g.id));
    return [...baseCombined, ...pendingLocal]
      .filter((g) => !departedSet.has(g.id))
      .map((group) => {
        const override = groupOverrides[group.id];
        return override ? { ...group, ...override } : group;
      });
  }, [
    createdGroups,
    departedGroupIds,
    effectiveActiveSource,
    effectiveArchivedSource,
    groupOverrides,
  ]);

  const activeGroups = React.useMemo(
    () => allGroups.filter((g) => g.status !== "ARCHIVED"),
    [allGroups],
  );
  const archivedGroups = React.useMemo(
    () => allGroups.filter((g) => g.status === "ARCHIVED"),
    [allGroups],
  );

  const selectedGroup = React.useMemo(() => {
    if (inspectedArchivedId) {
      const archivedMatch = archivedGroups.find(
        (g) => g.id === inspectedArchivedId,
      );
      if (archivedMatch) return archivedMatch;
    }
    if (activeGroups.length === 0) return archivedGroups[0] ?? null;
    if (activeGroupId && activeGroupId !== "all") {
      const matched = activeGroups.find((g) => g.id === activeGroupId);
      if (matched) return matched;
    }
    return activeGroups[0];
  }, [activeGroupId, activeGroups, archivedGroups, inspectedArchivedId]);

  const simplifiedTransfers = React.useMemo<
    {
      payer: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
      recipient: ReturnType<
        typeof composeSplitGroupViewModel
      >["members"][number];
      amountCents: number;
    }[]
  >(() => {
    if (!selectedGroup) return [];
    const memberById = new Map(selectedGroup.members.map((m) => [m.userId, m]));
    const transfers: {
      payer: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
      recipient: ReturnType<
        typeof composeSplitGroupViewModel
      >["members"][number];
      amountCents: number;
    }[] = [];
    for (const debt of selectedGroup.debts) {
      const payer = memberById.get(debt.payerId);
      const recipient = memberById.get(debt.recipientId);
      if (payer && recipient) {
        transfers[transfers.length] = {
          payer,
          recipient,
          amountCents: debt.amountCents,
        };
      }
    }
    return transfers;
  }, [selectedGroup]);

  const settlementDebts = React.useMemo(
    () =>
      selectedGroup
        ? selectedGroup.debts.map((debt) => ({
            ...debt,
            groupName: selectedGroup.name,
          }))
        : [],
    [selectedGroup],
  );

  const activeMemberCount = selectedGroup
    ? selectedGroup.members.filter((m) => m.status === "ACTIVE").length
    : 0;
  const perMemberCents =
    selectedGroup && activeMemberCount > 0
      ? Math.round(selectedGroup.cycleTurnoverCents / activeMemberCount)
      : 0;

  return {
    allGroups,
    activeGroups,
    archivedGroups,
    selectedGroup,
    effectiveCooldownsSource,
    simplifiedTransfers,
    settlementDebts,
    perMemberCents,
    effectiveLoadError: initialData.loadError ?? refreshError,
    reload,
    setCreatedGroups,
    setDepartedGroupIds,
    setGroupOverrides,
  };
}
