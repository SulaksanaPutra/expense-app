"use client";

import * as React from "react";
import { REALTIME_LEDGER_CHANGE_EVENT } from "@/components/shell/notifications";
import type { RealtimeLedgerChangeDetail } from "@/components/shell/types";
import type { SimplifiedTransfer } from "@/app/(app)/split-groups/components/SplitGroupMembersTab";
import type {
  SplitGroupViewModel,
  SplitGroupsPageData,
} from "@/app/(app)/split-groups/components/types";
import { useGroupsData } from "./use-groups-data";

export function useGroupsState({
  initialData,
  cycle,
  activeGroupId,
  currentUserId,
  inspectedArchivedId,
}: {
  initialData: SplitGroupsPageData;
  cycle: string;
  activeGroupId: string | null;
  currentUserId?: string;
  inspectedArchivedId: string | null;
}) {
  const [createdGroups, setCreatedGroups] = React.useState<
    SplitGroupViewModel[]
  >([]);
  const [departedGroupIds, setDepartedGroupIds] = React.useState<string[]>([]);
  const [groupOverrides, setGroupOverrides] = React.useState<
    Record<string, Partial<SplitGroupViewModel>>
  >({});

  const { serverData, refreshError, reload } = useGroupsData({
    cycle,
    initialCycleSlug: initialData.cycleSlug,
    currentUserId,
  });

  React.useEffect(() => {
    const handleRealtimeChange = (event: Event) => {
      const detail = (event as CustomEvent<RealtimeLedgerChangeDetail>).detail;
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
      }
    };
    window.addEventListener(REALTIME_LEDGER_CHANGE_EVENT, handleRealtimeChange);
    return () =>
      window.removeEventListener(
        REALTIME_LEDGER_CHANGE_EVENT,
        handleRealtimeChange,
      );
  }, [reload]);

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

  const simplifiedTransfers = React.useMemo<SimplifiedTransfer[]>(() => {
    if (!selectedGroup) return [];
    const memberById = new Map(
      selectedGroup.members.map((m) => [m.userId, m]),
    );
    const transfers: SimplifiedTransfer[] = [];
    for (const debt of selectedGroup.debts) {
      const payer = memberById.get(debt.payerId);
      const recipient = memberById.get(debt.recipientId);
      if (payer && recipient) {
        transfers.push({ payer, recipient, amountCents: debt.amountCents });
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
