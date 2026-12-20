"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOptionalGroupState } from "@/components/shared/group-state-provider";
import type { GroupAuditLogResource } from "@/dto/audit-logs";
import type { GroupResource } from "@/dto/groups";
import type { SettlementResource } from "@/dto/settlements";
import { invalidateGroupDomain } from "@/utils/query-keys";
import { formatMinorUnits } from "@/utils/money";
import { buildOptimisticGroupViewModel } from "@/app/(app)/split-groups/utils/group-ui-helpers";

export function useGroupsMutations({
  allGroups,
  activeGroups,
  currentUserId,
  setInspectedArchivedId,
  setViewTab,
  setCreatedGroups,
  setGroupOverrides,
  upsertGroup,
  pushToast,
}: {
  allGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  activeGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  currentUserId?: string;
  setInspectedArchivedId: React.Dispatch<React.SetStateAction<string | null>>;
  setViewTab: React.Dispatch<React.SetStateAction<"active" | "archived">>;
  setCreatedGroups: React.Dispatch<
    React.SetStateAction<
      (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })[]
    >
  >;
  setGroupOverrides: React.Dispatch<
    React.SetStateAction<
      Record<
        string,
        Partial<
          ReturnType<typeof composeSplitGroupViewModel> & {
            isCurrentCycleClosed?: boolean;
            auditLogs?: GroupAuditLogResource[];
          }
        >
      >
    >
  >;
  upsertGroup: (
    group: ReturnType<typeof composeShellState>["groups"][number] & {
      members?: Array<{
        id: string;
        fullName: string;
        avatarUrl?: string | null;
      }>;
    },
    options?: { activate?: boolean },
  ) => void;
  pushToast: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}) {
  const queryClient = useQueryClient();
  const groupState = useOptionalGroupState();

  const handleRatiosSaved = React.useCallback(
    (result: {
      groupId: string;
      groupStatus: GroupResource["status"];
      splitMode: GroupResource["splitMode"];
      memberShares: Array<{ userId: string; sharePercentage: number }>;
      auditEntry?: GroupAuditLogResource;
    }) => {
      const shareByUser = new Map(
        result.memberShares.map((item) => [item.userId, item.sharePercentage]),
      );

      setGroupOverrides((prev) => {
        const currentGroup = activeGroups.find((g) => g.id === result.groupId);
        if (!currentGroup) return prev;
        const existingLogs =
          prev[result.groupId]?.auditLogs ?? currentGroup.auditLogs ?? [];
        const nextAuditLogs = result.auditEntry
          ? [result.auditEntry, ...existingLogs]
          : existingLogs;

        return {
          ...prev,
          [result.groupId]: {
            ...prev[result.groupId],
            status: result.groupStatus,
            splitMode: result.splitMode,
            auditLogs: nextAuditLogs,
            members: currentGroup.members.map((member) => ({
              ...member,
              sharePercentage:
                shareByUser.get(member.userId) ?? member.sharePercentage,
            })),
          },
        };
      });

      groupState?.mergeGroupPatch(result.groupId, {
        status: result.groupStatus,
        splitMode: result.splitMode,
      });

      pushToast({
        tone: "success",
        title: "Split ratios updated",
        description:
          result.splitMode === "EQUAL"
            ? "Equal split allocation saved for all active members."
            : "Custom split ratios saved and group status restored to active.",
      });
      void invalidateGroupDomain(queryClient, {
        groupId: result.groupId,
        userId: currentUserId,
        scope: "all",
      });
    },
    [
      activeGroups,
      currentUserId,
      groupState,
      pushToast,
      queryClient,
      setGroupOverrides,
    ],
  );

  const handleRulesSaved = React.useCallback(
    (
      updatedGroup: ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      },
      shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
        members?: Array<{
          id: string;
          fullName: string;
          avatarUrl?: string | null;
        }>;
      },
    ) => {
      setGroupOverrides((prev) => ({
        ...prev,
        [updatedGroup.id]: {
          ...prev[updatedGroup.id],
          name: updatedGroup.name,
          category: updatedGroup.category,
          status: updatedGroup.status,
          baseCurrency: updatedGroup.baseCurrency,
          splitMode: updatedGroup.splitMode,
          billingCycleAnchorDay: updatedGroup.billingCycleAnchorDay,
          cycleResetDay: updatedGroup.cycleResetDay,
          autoSettleOnReset: updatedGroup.autoSettleOnReset,
          allowAnyMemberAddExpense: updatedGroup.allowAnyMemberAddExpense,
          requireReceiptOver100: updatedGroup.requireReceiptOver100,
          sendCycleCloseReminders: updatedGroup.sendCycleCloseReminders,
          members: updatedGroup.members,
        },
      }));

      groupState?.mergeGroupPatch(updatedGroup.id, {
        name: updatedGroup.name,
        category: updatedGroup.category,
        status: updatedGroup.status,
        baseCurrency: updatedGroup.baseCurrency,
        splitMode: updatedGroup.splitMode,
        billingCycleAnchorDay: updatedGroup.billingCycleAnchorDay,
        cycleResetDay: updatedGroup.cycleResetDay,
        allowAnyMemberAddExpense: updatedGroup.allowAnyMemberAddExpense,
        requireReceiptOver100: updatedGroup.requireReceiptOver100,
      });

      upsertGroup(shellGroup);
      pushToast({
        tone: "success",
        title: "Split rules saved",
        description: `Updated split rules and policies for ${updatedGroup.name}.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: updatedGroup.id,
        userId: currentUserId,
        scope: "all",
      });
    },
    [
      currentUserId,
      groupState,
      pushToast,
      queryClient,
      setGroupOverrides,
      upsertGroup,
    ],
  );

  const handleGroupCreated = React.useCallback(
    ({
      group,
      shellGroup,
    }: {
      group: GroupResource;
      shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
        members?: Array<{
          id: string;
          fullName: string;
          avatarUrl?: string | null;
        }>;
      };
    }) => {
      const optimistic = buildOptimisticGroupViewModel(
        group,
        shellGroup,
        currentUserId,
      );
      setCreatedGroups((prev) =>
        prev.some((item) => item.id === optimistic.id)
          ? prev
          : [...prev, optimistic],
      );
      setViewTab("active");
      setInspectedArchivedId(null);
      upsertGroup(shellGroup, { activate: true });
      pushToast({
        tone: "success",
        title: "Split group created",
        description: `${group.name} is now your active group.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: group.id,
        userId: currentUserId,
        scope: "all",
      });
    },
    [
      currentUserId,
      pushToast,
      queryClient,
      setCreatedGroups,
      setInspectedArchivedId,
      setViewTab,
      upsertGroup,
    ],
  );

  const handleGroupUpdated = React.useCallback(
    ({
      group,
      shellGroup,
      invitedEmails,
      removedMemberIds,
    }: {
      group: GroupResource;
      shellGroup: ReturnType<typeof composeShellState>["groups"][number] & {
        members?: Array<{
          id: string;
          fullName: string;
          avatarUrl?: string | null;
        }>;
      };
      invitedEmails: string[];
      removedMemberIds: string[];
    }) => {
      const removedSet = new Set(removedMemberIds);
      setGroupOverrides((prev) => {
        const existing = allGroups.find((g) => g.id === group.id);
        const mergedMembers = (existing?.members ?? []).filter(
          (m) => !removedSet.has(m.userId),
        );
        return {
          ...prev,
          [group.id]: {
            ...prev[group.id],
            name: group.name,
            category: group.category,
            groupType: group.groupType,
            baseCurrency: group.baseCurrency,
            splitMode: group.splitMode,
            members: mergedMembers,
          },
        };
      });

      groupState?.mergeGroupPatch(group.id, {
        name: group.name,
        category: group.category,
        groupType: group.groupType,
        baseCurrency: group.baseCurrency,
        splitMode: group.splitMode,
      });

      upsertGroup(shellGroup);
      pushToast({
        tone: "success",
        title: "Group updated",
        description:
          invitedEmails.length > 0
            ? `Saved changes to ${group.name} and invited ${invitedEmails.length} ${invitedEmails.length === 1 ? "member" : "members"}.`
            : `Saved changes to ${group.name}.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: group.id,
        userId: currentUserId,
        scope: "all",
      });
    },
    [
      allGroups,
      currentUserId,
      groupState,
      pushToast,
      queryClient,
      setGroupOverrides,
      upsertGroup,
    ],
  );

  const handleSettlementRecorded = React.useCallback(
    (settlement: SettlementResource) => {
      if (settlement.status === "PENDING_CONFIRMATION") {
        pushToast({
          tone: "info",
          title: "Payment marked as paid",
          description: `Logged ${formatMinorUnits(settlement.amountCents, settlement.currency)} payment pending recipient confirmation.`,
        });
        void invalidateGroupDomain(queryClient, {
          groupId: settlement.groupId,
          userId: currentUserId,
          scope: "metrics",
        });
        return;
      }

      setGroupOverrides((prev) => {
        const target = allGroups.find((g) => g.id === settlement.groupId);
        if (!target) return prev;
        const currentMembers = prev[target.id]?.members ?? target.members;
        const updatedMembers = currentMembers.map((m) => {
          if (m.userId === settlement.payerId) {
            return {
              ...m,
              balanceCents: m.balanceCents + settlement.amountCents,
            };
          }
          if (m.userId === settlement.recipientId) {
            return {
              ...m,
              balanceCents: m.balanceCents - settlement.amountCents,
            };
          }
          return m;
        });
        const selfMember = updatedMembers.find((m) => m.isCurrentUser);
        const existingLogs =
          prev[target.id]?.auditLogs ?? target.auditLogs ?? [];
        const railLabel = settlement.paymentRail ?? "OTHER";
        const newAuditEntry: GroupAuditLogResource = {
          id: `settlement-${settlement.id}`,
          groupId: target.id,
          category: "LEDGER",
          eventType: "SETTLEMENT_RECORDED",
          actorId: settlement.payerId,
          actor: settlement.payer,
          summary: `${settlement.payer.fullName} settled ${formatMinorUnits(settlement.amountCents, settlement.currency || target.baseCurrency)} with ${settlement.recipient.fullName}`,
          details: [`Payment rail: ${railLabel}`],
          createdAt: settlement.settledAt,
        };
        return {
          ...prev,
          [target.id]: {
            ...prev[target.id],
            members: updatedMembers,
            userNetLedgerCents:
              selfMember?.balanceCents ?? target.userNetLedgerCents,
            isFullySettled: updatedMembers.every((m) => m.balanceCents === 0),
            auditLogs: [newAuditEntry, ...existingLogs],
          },
        };
      });
      pushToast({
        tone: "success",
        title: "Settlement recorded",
        description: `Logged ${formatMinorUnits(settlement.amountCents, settlement.currency)} settlement.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: settlement.groupId,
        userId: currentUserId,
        scope: "metrics",
      });
    },
    [allGroups, currentUserId, pushToast, queryClient, setGroupOverrides],
  );

  return {
    handleRatiosSaved,
    handleRulesSaved,
    handleGroupCreated,
    handleGroupUpdated,
    handleSettlementRecorded,
  };
}
