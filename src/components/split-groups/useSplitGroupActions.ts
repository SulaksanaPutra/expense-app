"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { ToastItem } from "@/components/ui";
import type { ShellGroupSummary } from "@/components/shell/types";
import { formatCycleLabel } from "@/utils/url-state";
import type { GroupAuditLogEntry } from "@/services/groups/audit-log";
import { buildInviteJoinUrl } from "@/utils/group-helpers";
import {
  formatCooldownLabel,
  getReminderCooldownKey,
  REMINDER_COOLDOWN_MS,
} from "@/utils/group-helpers";
import type { ReminderCooldownInfo } from "@/services/groups/reminders";
import { toShellGroupSummary } from "@/utils/group-helpers";
import type {
  SplitGroupDetail,
  SplitGroupMemberDetail,
} from "@/services/groups/types";
import { simplifyBipartiteGroupDebts } from "@/utils/debt-simplification";
import { formatMinorUnits } from "@/utils/money";
import type {
  Database,
  GroupStatus,
  MemberStatus,
  SplitMode,
} from "@/types/database";
import type { SimplifiedTransfer } from "./SplitGroupMembersTab";

export function buildInvitePath(group: SplitGroupDetail): string {
  if (!group.inviteToken) return "";
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://ledgersplit.app";
  return buildInviteJoinUrl(group.slug, group.inviteToken, origin);
}

export function computeSimplifiedTransfers(
  group: SplitGroupDetail,
): SimplifiedTransfer[] {
  const memberById = new Map(group.members.map((m) => [m.userId, m]));
  const netByUser = new Map<string, number>();
  for (const m of group.members) {
    netByUser.set(m.userId, Math.trunc(m.netBalanceCents));
  }
  const edges = simplifyBipartiteGroupDebts({
    group: {
      id: group.id,
      name: group.name,
      baseCurrency: group.baseCurrency,
      simplifyDebts: true,
      members: group.members.map((m) => ({
        userId: m.userId,
        name: m.name,
        instantSettlementTag: null,
      })),
    },
    netByUser,
  });

  const transfers: SimplifiedTransfer[] = [];
  for (const edge of edges) {
    const payer = memberById.get(edge.payerId);
    const recipient = memberById.get(edge.recipientId);
    if (payer && recipient) {
      transfers.push({ payer, recipient, amountCents: edge.amountCents });
    }
  }
  return transfers;
}

export interface UseSplitGroupActionsParams {
  allGroups: SplitGroupDetail[];
  activeGroups: SplitGroupDetail[];
  initialReminderCooldowns?: ReminderCooldownInfo[];
  cycle: string;
  inspectedArchivedId: string | null;
  setInspectedArchivedId: React.Dispatch<React.SetStateAction<string | null>>;
  setViewTab: React.Dispatch<React.SetStateAction<"active" | "archived">>;
  setCreatedGroups: React.Dispatch<React.SetStateAction<SplitGroupDetail[]>>;
  setDepartedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
  setGroupOverrides: React.Dispatch<
    React.SetStateAction<Record<string, Partial<SplitGroupDetail>>>
  >;
  archiveTargetGroup: SplitGroupDetail | null;
  setArchiveTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupDetail | null>
  >;
  deleteTargetGroup: SplitGroupDetail | null;
  setDeleteTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupDetail | null>
  >;
  leaveTargetGroup: SplitGroupDetail | null;
  setLeaveTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupDetail | null>
  >;
  removeTarget: {
    group: SplitGroupDetail;
    member: SplitGroupMemberDetail;
  } | null;
  setRemoveTarget: React.Dispatch<
    React.SetStateAction<{
      group: SplitGroupDetail;
      member: SplitGroupMemberDetail;
    } | null>
  >;
  closeCycleTargetGroup: SplitGroupDetail | null;
  setCloseCycleTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupDetail | null>
  >;
  upsertGroup: (
    group: ShellGroupSummary,
    options?: { activate?: boolean },
  ) => void;
}

export function useSplitGroupActions({
  allGroups,
  activeGroups,
  initialReminderCooldowns,
  cycle,
  inspectedArchivedId,
  setInspectedArchivedId,
  setViewTab,
  setCreatedGroups,
  setDepartedGroupIds,
  setGroupOverrides,
  archiveTargetGroup,
  setArchiveTargetGroup,
  deleteTargetGroup,
  setDeleteTargetGroup,
  leaveTargetGroup,
  setLeaveTargetGroup,
  removeTarget,
  setRemoveTarget,
  closeCycleTargetGroup,
  setCloseCycleTargetGroup,
  upsertGroup,
}: UseSplitGroupActionsParams) {
  const router = useRouter();
  const [actionLoading, setActionLoading] = React.useState(false);
  const [copiedGroupId, setCopiedGroupId] = React.useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = React.useState("");
  const [regeneratingGroupId, setRegeneratingGroupId] = React.useState<
    string | null
  >(null);
  const [restoringGroupId, setRestoringGroupId] = React.useState<string | null>(
    null,
  );
  const [cooldownOverrides, setCooldownOverrides] = React.useState<
    Record<string, ReminderCooldownInfo>
  >({});
  const [sendingReminderKeys, setSendingReminderKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [nowTickMs, setNowTickMs] = React.useState(() => Date.now());
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const toastCounterRef = React.useRef(0);
  const copyTimerRef = React.useRef<number | null>(null);
  const actionLockRef = React.useRef(false);
  const restoringLockRef = React.useRef(false);
  const inFlightReminderKeysRef = React.useRef<Set<string>>(new Set());

  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
    toastCounterRef.current += 1;
    const id = `sg-toast-${toastCounterRef.current}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
  }, []);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const cooldownMap = React.useMemo(() => {
    const map: Record<string, ReminderCooldownInfo> = {};
    for (const item of initialReminderCooldowns ?? []) {
      map[getReminderCooldownKey(item.groupId, item.debtorId)] = item;
    }
    for (const [key, item] of Object.entries(cooldownOverrides)) {
      map[key] = item;
    }
    return map;
  }, [cooldownOverrides, initialReminderCooldowns]);

  const hasActiveCooldown = React.useMemo(() => {
    return Object.values(cooldownMap).some((info) => {
      const nextAllowedMs = Date.parse(info.nextAllowedAt);
      return Number.isFinite(nextAllowedMs) && nextAllowedMs > nowTickMs;
    });
  }, [cooldownMap, nowTickMs]);

  React.useEffect(() => {
    if (!hasActiveCooldown) return;
    const timer = window.setInterval(() => {
      setNowTickMs(Date.now());
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [hasActiveCooldown]);

  const getActiveCooldown = React.useCallback(
    (groupId: string, debtorId: string): ReminderCooldownInfo | null => {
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

  const handleCopyInviteLink = React.useCallback(
    async (group: SplitGroupDetail) => {
      const link = buildInvitePath(group);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }

      try {
        if (!navigator?.clipboard?.writeText) {
          throw new Error("Clipboard API unavailable");
        }
        await navigator.clipboard.writeText(link);
        setCopiedGroupId(group.id);
        setCopyStatusText("Copied");
        pushToast({
          tone: "success",
          title: "Invite link copied",
          description: `Copied invitation URL for ${group.name}.`,
        });
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedGroupId((curr) => (curr === group.id ? null : curr));
          setCopyStatusText("");
        }, 2000);
      } catch {
        setCopiedGroupId(null);
        setCopyStatusText("Copy failed");
        pushToast({
          tone: "info",
          title: "Copy failed",
          description: "Select and copy the invitation link manually.",
        });
        copyTimerRef.current = window.setTimeout(() => {
          setCopyStatusText("");
        }, 2000);
      }
    },
    [pushToast],
  );

  const handleRegenerateInviteLink = React.useCallback(
    async (group: SplitGroupDetail) => {
      if (group.currentUserRole !== "ADMIN") return;
      setRegeneratingGroupId(group.id);

      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(group.id)}/invite/regenerate`,
          { method: "POST" },
        );
        const payload = (await response.json()) as {
          error?: string;
          inviteToken?: string;
          inviteTokenVersion?: number;
        };

        if (!response.ok || !payload.inviteToken) {
          pushToast({
            tone: "error",
            title: "Could not regenerate link",
            description:
              payload.error ||
              "Failed to rotate invite link. Please try again.",
          });
          return;
        }

        setGroupOverrides((prev) => {
          const existingLogs =
            prev[group.id]?.auditLogs ?? group.auditLogs ?? [];
          const nextVersion = payload.inviteTokenVersion;
          const regenEntry: GroupAuditLogEntry = {
            id: `local-regen-${group.id}-${Date.now()}`,
            groupId: group.id,
            category: "GOVERNANCE",
            eventType: "INVITE_LINK_REGENERATED",
            actorId: null,
            actorName: "Group Admin",
            summary: `Regenerated invite link${nextVersion ? ` (v${nextVersion})` : ""} and revoked prior links`,
            details: nextVersion
              ? [`Active invite token version: v${nextVersion}`]
              : [],
            createdAt: new Date().toISOString(),
          };

          return {
            ...prev,
            [group.id]: {
              ...prev[group.id],
              inviteToken: payload.inviteToken,
              inviteTokenVersion: payload.inviteTokenVersion,
              auditLogs: [regenEntry, ...existingLogs],
            },
          };
        });
        setCopiedGroupId(null);
        pushToast({
          tone: "success",
          title: "Invite link regenerated",
          description: "All previous invite links for this group are now revoked.",
        });
        router.refresh();
      } catch {
        pushToast({
          tone: "error",
          title: "Network error",
          description: "Could not regenerate invite link. Please try again.",
        });
      } finally {
        setRegeneratingGroupId(null);
      }
    },
    [pushToast, router, setGroupOverrides],
  );

  const handleRatiosSaved = React.useCallback(
    (result: {
      groupId: string;
      groupStatus: GroupStatus;
      defaultSplitMode: SplitMode;
      memberShares: Array<{ userId: string; sharePercentage: number }>;
      auditEntry?: GroupAuditLogEntry;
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
            defaultSplitMode: result.defaultSplitMode,
            auditLogs: nextAuditLogs,
            members: currentGroup.members.map((member) => ({
              ...member,
              sharePercentage:
                shareByUser.get(member.userId) ?? member.sharePercentage,
            })),
          },
        };
      });

      pushToast({
        tone: "success",
        title: "Split ratios updated",
        description:
          result.defaultSplitMode === "EQUAL"
            ? "Equal split allocation saved for all active members."
            : "Custom split ratios saved and group status restored to active.",
      });
      router.refresh();
    },
    [activeGroups, pushToast, router, setGroupOverrides],
  );

  const handleRulesSaved = React.useCallback(
    (updatedGroup: SplitGroupDetail, shellGroup: ShellGroupSummary) => {
      setGroupOverrides((prev) => {
        const existing = allGroups.find((g) => g.id === updatedGroup.id);
        const existingMemberMap = new Map(
          (existing?.members ?? []).map((m) => [m.userId, m]),
        );
        const mergedMembers =
          updatedGroup.members.length > 0
            ? updatedGroup.members.map((m) => {
                const prevMember = existingMemberMap.get(m.userId);
                return {
                  ...m,
                  paidThisPeriodCents:
                    prevMember?.paidThisPeriodCents ?? m.paidThisPeriodCents,
                  netBalanceCents:
                    prevMember?.netBalanceCents ?? m.netBalanceCents,
                };
              })
            : (existing?.members ?? []);

        return {
          ...prev,
          [updatedGroup.id]: {
            ...prev[updatedGroup.id],
            status: updatedGroup.status,
            baseCurrency: updatedGroup.baseCurrency,
            defaultSplitMode: updatedGroup.defaultSplitMode,
            billingCycleAnchorDay: updatedGroup.billingCycleAnchorDay,
            cycleResetDay: updatedGroup.cycleResetDay,
            autoSettleOnReset: updatedGroup.autoSettleOnReset,
            allowAnyMemberAddExpense: updatedGroup.allowAnyMemberAddExpense,
            requireReceiptOver100: updatedGroup.requireReceiptOver100,
            sendCycleCloseReminders: updatedGroup.sendCycleCloseReminders,
            members: mergedMembers,
          },
        };
      });

      upsertGroup(shellGroup);
      pushToast({
        tone: "success",
        title: "Split rules saved",
        description: `Updated split rules and policies for ${updatedGroup.name}.`,
      });
      router.refresh();
    },
    [allGroups, pushToast, router, setGroupOverrides, upsertGroup],
  );

  const handleGroupCreated = React.useCallback(
    ({
      group,
      shellGroup,
    }: {
      group: SplitGroupDetail;
      shellGroup: ShellGroupSummary;
    }) => {
      setCreatedGroups((prev) => {
        if (prev.some((item) => item.id === group.id)) {
          return prev;
        }
        return [...prev, group];
      });
      setViewTab("active");
      setInspectedArchivedId(null);
      upsertGroup(shellGroup, { activate: true });
      pushToast({
        tone: "success",
        title: "Split group created",
        description: `${group.name} is now your active group.`,
      });
      router.refresh();
    },
    [pushToast, router, setCreatedGroups, setInspectedArchivedId, setViewTab, upsertGroup],
  );

  const handleGroupUpdated = React.useCallback(
    ({
      group,
      shellGroup,
      invitedEmails,
      removedMemberIds,
    }: {
      group: SplitGroupDetail;
      shellGroup: ShellGroupSummary;
      invitedEmails: string[];
      removedMemberIds: string[];
    }) => {
      const removedSet = new Set(removedMemberIds);
      setGroupOverrides((prev) => {
        const existing = allGroups.find((g) => g.id === group.id);
        const mergedMembers =
          group.members.length > 0
            ? group.members
            : (existing?.members ?? []).filter(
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
            defaultSplitMode: group.defaultSplitMode,
            members: mergedMembers,
          },
        };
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
      router.refresh();
    },
    [allGroups, pushToast, router, setGroupOverrides, upsertGroup],
  );

  const handleArchiveGroupConfirm = React.useCallback(async () => {
    if (!archiveTargetGroup || actionLockRef.current) return;
    actionLockRef.current = true;
    setActionLoading(true);
    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(archiveTargetGroup.id)}/archive`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            reason: "Archived by group admin.",
          }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        archivedAt?: string | null;
        auditEntry?: GroupAuditLogEntry;
      };

      if (!response.ok) {
        pushToast({
          tone: "error",
          title: "Could not archive group",
          description: payload.error || "Failed to archive group.",
        });
        return;
      }

      const archivedId = archiveTargetGroup.id;
      const archivedName = archiveTargetGroup.name;
      const archivedAt = payload.archivedAt ?? new Date().toISOString();
      setGroupOverrides((prev) => {
        const existingLogs =
          prev[archivedId]?.auditLogs ?? archiveTargetGroup.auditLogs ?? [];
        return {
          ...prev,
          [archivedId]: {
            ...prev[archivedId],
            status: "ARCHIVED",
            archivedAt,
            auditLogs: payload.auditEntry
              ? [payload.auditEntry, ...existingLogs]
              : existingLogs,
          },
        };
      });
      upsertGroup({
        ...toShellGroupSummary(archiveTargetGroup),
        status: "ARCHIVED",
      });
      if (inspectedArchivedId === archivedId) {
        setInspectedArchivedId(null);
      }
      setArchiveTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Group archived",
        description: `${archivedName} is now read-only under Archived.`,
      });
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Unable to archive group. Please try again.",
      });
    } finally {
      actionLockRef.current = false;
      setActionLoading(false);
    }
  }, [
    archiveTargetGroup,
    inspectedArchivedId,
    pushToast,
    router,
    setArchiveTargetGroup,
    setGroupOverrides,
    setInspectedArchivedId,
    upsertGroup,
  ]);

  const handleRestoreGroup = React.useCallback(
    async (group: SplitGroupDetail) => {
      if (restoringLockRef.current) return;
      restoringLockRef.current = true;
      setRestoringGroupId(group.id);
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(group.id)}/restore`,
          { method: "POST" },
        );
        const payload = (await response.json().catch(() => ({}))) as {
          error?: string;
          status?: GroupStatus;
          auditEntry?: GroupAuditLogEntry;
        };

        if (!response.ok) {
          pushToast({
            tone: "error",
            title: "Could not restore group",
            description: payload.error || "Failed to restore group.",
          });
          return;
        }

        const nextStatus: GroupStatus = payload.status ?? "ACTIVE";
        setGroupOverrides((prev) => {
          const existingLogs =
            prev[group.id]?.auditLogs ?? group.auditLogs ?? [];
          return {
            ...prev,
            [group.id]: {
              ...prev[group.id],
              status: nextStatus,
              archivedAt: null,
              auditLogs: payload.auditEntry
                ? [payload.auditEntry, ...existingLogs]
                : existingLogs,
            },
          };
        });
        upsertGroup(
          {
            ...toShellGroupSummary(group),
            status: nextStatus,
          },
          { activate: true },
        );
        setInspectedArchivedId(null);
        setViewTab("active");
        pushToast({
          tone: "success",
          title: "Group restored",
          description: `${group.name} is active again.`,
        });
        router.refresh();
      } catch {
        pushToast({
          tone: "error",
          title: "Network error",
          description: "Unable to restore group. Please try again.",
        });
      } finally {
        restoringLockRef.current = false;
        setRestoringGroupId(null);
      }
    },
    [
      pushToast,
      router,
      setGroupOverrides,
      setInspectedArchivedId,
      setViewTab,
      upsertGroup,
    ],
  );

  const handleDeleteGroupConfirm = React.useCallback(async () => {
    if (!deleteTargetGroup || actionLockRef.current) return;
    actionLockRef.current = true;
    setActionLoading(true);
    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(deleteTargetGroup.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        pushToast({
          tone: "error",
          title: "Could not delete group",
          description: payload.error || "Failed to permanently delete group.",
        });
        return;
      }

      const deletedId = deleteTargetGroup.id;
      const deletedName = deleteTargetGroup.name;
      setDepartedGroupIds((prev) =>
        prev.includes(deletedId) ? prev : [...prev, deletedId],
      );
      if (inspectedArchivedId === deletedId) {
        setInspectedArchivedId(null);
      }
      setDeleteTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Group deleted",
        description: `${deletedName} has been permanently deleted.`,
      });
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Unable to delete group. Please try again.",
      });
    } finally {
      actionLockRef.current = false;
      setActionLoading(false);
    }
  }, [
    deleteTargetGroup,
    inspectedArchivedId,
    pushToast,
    router,
    setDeleteTargetGroup,
    setDepartedGroupIds,
    setInspectedArchivedId,
  ]);

  const handleLeaveGroupConfirm = React.useCallback(async () => {
    if (!leaveTargetGroup || actionLockRef.current) return;
    actionLockRef.current = true;
    setActionLoading(true);
    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(leaveTargetGroup.id)}/leave`,
        { method: "POST" },
      );
      const payload = (await response.json()) as {
        error?: string;
      };

      if (!response.ok) {
        pushToast({
          tone: "error",
          title: "Cannot leave group",
          description:
            payload.error || "Unable to leave group. Please try again.",
        });
        return;
      }

      const departedId = leaveTargetGroup.id;
      const departedName = leaveTargetGroup.name;
      setDepartedGroupIds((prev) =>
        prev.includes(departedId) ? prev : [...prev, departedId],
      );
      setLeaveTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Left split group",
        description: `You have departed ${departedName}.`,
      });
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Unable to leave group. Please try again.",
      });
    } finally {
      actionLockRef.current = false;
      setActionLoading(false);
    }
  }, [leaveTargetGroup, pushToast, router, setDepartedGroupIds, setLeaveTargetGroup]);

  const handleRemoveMemberConfirm = React.useCallback(async () => {
    if (!removeTarget || actionLockRef.current) return;
    const { group, member } = removeTarget;
    actionLockRef.current = true;
    setActionLoading(true);

    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(group.id)}/members/${encodeURIComponent(member.userId)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json()) as {
        error?: string;
        transition?: "FORMER_MEMBER" | "REMOVED";
        groupStatus?: GroupStatus;
        memberShares?: Array<{
          userId: string;
          status: MemberStatus;
          sharePercentage: number;
        }>;
        auditEntry?: GroupAuditLogEntry;
      };

      if (!response.ok) {
        pushToast({
          tone: "error",
          title: "Could not remove member",
          description:
            payload.error || "Failed to remove member. Please try again.",
        });
        return;
      }

      const shareByUser = new Map(
        (payload.memberShares ?? []).map((item) => [item.userId, item]),
      );

      setGroupOverrides((prev) => {
        const current = allGroups.find((g) => g.id === group.id) ?? group;
        const existingLogs =
          prev[group.id]?.auditLogs ?? current.auditLogs ?? [];
        const nextAuditLogs = payload.auditEntry
          ? [payload.auditEntry, ...existingLogs]
          : existingLogs;

        const nextMembers =
          payload.transition === "REMOVED"
            ? current.members
                .filter((m) => m.userId !== member.userId)
                .map((m) => ({
                  ...m,
                  sharePercentage:
                    shareByUser.get(m.userId)?.sharePercentage ??
                    m.sharePercentage,
                }))
            : current.members.map((m) => {
                if (m.userId === member.userId) {
                  return {
                    ...m,
                    status: "FORMER_MEMBER" as MemberStatus,
                    role: "MEMBER" as const,
                    sharePercentage: 0,
                  };
                }
                return {
                  ...m,
                  sharePercentage:
                    shareByUser.get(m.userId)?.sharePercentage ??
                    m.sharePercentage,
                };
              });

        return {
          ...prev,
          [group.id]: {
            ...prev[group.id],
            status: payload.groupStatus ?? current.status,
            members: nextMembers,
            auditLogs: nextAuditLogs,
          },
        };
      });

      setRemoveTarget(null);
      pushToast({
        tone: "success",
        title:
          payload.transition === "FORMER_MEMBER"
            ? "Member transitioned to Former Member"
            : "Member removed",
        description:
          payload.transition === "FORMER_MEMBER"
            ? `${member.name} is excluded from future splits and can still settle remaining balances.`
            : `${member.name} has been removed from ${group.name}.`,
      });
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Could not remove member. Please try again.",
      });
    } finally {
      actionLockRef.current = false;
      setActionLoading(false);
    }
  }, [allGroups, pushToast, removeTarget, router, setGroupOverrides, setRemoveTarget]);

  const handleCloseCycleConfirm = React.useCallback(async () => {
    if (!closeCycleTargetGroup || actionLockRef.current) return;
    actionLockRef.current = true;
    setActionLoading(true);
    try {
      const response = await fetch(
        `/api/groups/${encodeURIComponent(closeCycleTargetGroup.id)}/billing-cycles/close`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ cycle }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        lockedExpenseCount?: number;
      };
      if (!response.ok) {
        pushToast({
          tone: "error",
          title: "Close cycle failed",
          description: payload.error || "Unable to close billing cycle.",
        });
        return;
      }

      const lockedCount = payload.lockedExpenseCount ?? 0;
      setGroupOverrides((prev) => ({
        ...prev,
        [closeCycleTargetGroup.id]: {
          ...prev[closeCycleTargetGroup.id],
          isCurrentCycleClosed: true,
        },
      }));
      const label = formatCycleLabel(cycle);
      pushToast({
        tone: "success",
        title: "Billing cycle closed & locked",
        description: `${label} for ${closeCycleTargetGroup.name} is now CLOSED (${lockedCount} ${lockedCount === 1 ? "expense" : "expenses"} locked).`,
      });
      setCloseCycleTargetGroup(null);
      router.refresh();
    } catch {
      pushToast({
        tone: "error",
        title: "Network error",
        description: "Unable to close billing cycle. Please try again.",
      });
    } finally {
      actionLockRef.current = false;
      setActionLoading(false);
    }
  }, [
    closeCycleTargetGroup,
    cycle,
    pushToast,
    router,
    setCloseCycleTargetGroup,
    setGroupOverrides,
  ]);

  const handleSendMemberReminder = React.useCallback(
    async (group: SplitGroupDetail, member: SplitGroupMemberDetail) => {
      const key = getReminderCooldownKey(group.id, member.userId);
      if (inFlightReminderKeysRef.current.has(key) || sendingReminderKeys[key]) {
        return;
      }

      inFlightReminderKeysRef.current.add(key);
      setSendingReminderKeys((prev) => ({ ...prev, [key]: true }));
      try {
        const response = await fetch(
          `/api/groups/${encodeURIComponent(group.id)}/reminders`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              debtor_id: member.userId,
              amount_cents: Math.abs(member.netBalanceCents),
            }),
          },
        );
        const payload = (await response.json()) as {
          ok?: boolean;
          error?: string;
          channel?: "PUSH" | "EMAIL" | "SMS";
          cooldown?: ReminderCooldownInfo;
          remaining_hours?: number;
          next_allowed_at?: string;
          last_sent_at?: string;
        };

        if (response.status === 429) {
          const remainingHours = Math.max(
            1,
            Math.trunc(
              payload.cooldown?.remainingHours ?? payload.remaining_hours ?? 24,
            ),
          );
          const now = Date.now();
          const cooldown: ReminderCooldownInfo = payload.cooldown ?? {
            groupId: group.id,
            debtorId: member.userId,
            creditorId: "",
            channel: "PUSH",
            sentAt: payload.last_sent_at ?? new Date(now).toISOString(),
            nextAllowedAt:
              payload.next_allowed_at ??
              new Date(
                now + Math.min(REMINDER_COOLDOWN_MS, remainingHours * 3_600_000),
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
              `${member.name}: ${formatCooldownLabel(cooldown.remainingHours)}.`,
          });
          return;
        }

        if (!response.ok || !payload.ok) {
          pushToast({
            tone: "error",
            title: "Could not send reminder",
            description:
              payload.error || "Unable to send settlement reminder.",
          });
          return;
        }

        const now = Date.now();
        const cooldown: ReminderCooldownInfo = payload.cooldown ?? {
          groupId: group.id,
          debtorId: member.userId,
          creditorId: "",
          channel: payload.channel ?? "PUSH",
          sentAt: new Date(now).toISOString(),
          nextAllowedAt: new Date(now + REMINDER_COOLDOWN_MS).toISOString(),
          remainingMs: REMINDER_COOLDOWN_MS,
          remainingHours: 24,
        };
        setCooldownOverrides((prev) => ({ ...prev, [key]: cooldown }));
        setNowTickMs(Date.now());

        const viaSms = payload.channel === "SMS";
        pushToast({
          tone: "success",
          title: viaSms ? "SMS reminder sent" : "Push reminder sent",
          description: viaSms
            ? `Dispatched SMS and in-app nudge to ${member.name}.`
            : `Sent Push/in-app settlement reminder to ${member.name}.`,
        });
        router.refresh();
      } catch {
        pushToast({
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
    [pushToast, router, sendingReminderKeys],
  );

  const handleSettlementRecorded = React.useCallback(
    (settlement: {
      id: string;
      group_id: string;
      payer_id: string;
      recipient_id: string;
      amount_cents: number;
      currency: string;
      payment_rail: string;
      settled_at: string;
      status?: Database["public"]["Tables"]["settlements"]["Row"]["status"];
    }) => {
      if (settlement.status === "PENDING_CONFIRMATION") {
        pushToast({
          tone: "info",
          title: "Payment marked as paid",
          description: `Logged ${formatMinorUnits(settlement.amount_cents, settlement.currency)} payment pending recipient confirmation.`,
        });
        router.refresh();
        return;
      }

      setGroupOverrides((prev) => {
        const target = allGroups.find((g) => g.id === settlement.group_id);
        if (!target) return prev;
        const currentMembers = prev[target.id]?.members ?? target.members;
        const updatedMembers = currentMembers.map((m) => {
          if (m.userId === settlement.payer_id) {
            return {
              ...m,
              netBalanceCents: m.netBalanceCents + settlement.amount_cents,
            };
          }
          if (m.userId === settlement.recipient_id) {
            return {
              ...m,
              netBalanceCents: m.netBalanceCents - settlement.amount_cents,
            };
          }
          return m;
        });
        const payer = updatedMembers.find(
          (m) => m.userId === settlement.payer_id,
        );
        const recipient = updatedMembers.find(
          (m) => m.userId === settlement.recipient_id,
        );
        const selfMember = updatedMembers.find((m) => m.isCurrentUser);
        const existingLogs =
          prev[target.id]?.auditLogs ?? target.auditLogs ?? [];
        const newAuditEntry: GroupAuditLogEntry = {
          id: `settlement-${settlement.id}`,
          groupId: target.id,
          category: "LEDGER",
          eventType: "SETTLEMENT_RECORDED",
          actorId: settlement.payer_id,
          actorName: payer?.name ?? "Member",
          summary: `${payer?.name ?? "Member"} settled ${formatMinorUnits(settlement.amount_cents, settlement.currency || target.baseCurrency)} with ${recipient?.name ?? "Member"}`,
          details: [`Payment rail: ${settlement.payment_rail}`],
          createdAt: settlement.settled_at,
        };
        return {
          ...prev,
          [target.id]: {
            ...prev[target.id],
            members: updatedMembers,
            userNetLedgerCents:
              selfMember?.netBalanceCents ?? target.userNetLedgerCents,
            isFullySettled: updatedMembers.every(
              (m) => m.netBalanceCents === 0,
            ),
            auditLogs: [newAuditEntry, ...existingLogs],
          },
        };
      });
      pushToast({
        tone: "success",
        title: "Settlement recorded",
        description: `Logged ${formatMinorUnits(settlement.amount_cents, settlement.currency)} settlement.`,
      });
      router.refresh();
    },
    [allGroups, pushToast, router, setGroupOverrides],
  );

  return {
    actionLoading,
    copiedGroupId,
    copyStatusText,
    regeneratingGroupId,
    restoringGroupId,
    sendingReminderKeys,
    toasts,
    pushToast,
    dismissToast,
    getActiveCooldown,
    handleCopyInviteLink,
    handleRegenerateInviteLink,
    handleRatiosSaved,
    handleRulesSaved,
    handleGroupCreated,
    handleGroupUpdated,
    handleArchiveGroupConfirm,
    handleRestoreGroup,
    handleDeleteGroupConfirm,
    handleLeaveGroupConfirm,
    handleRemoveMemberConfirm,
    handleCloseCycleConfirm,
    handleSendMemberReminder,
    handleSettlementRecorded,
  };
}
