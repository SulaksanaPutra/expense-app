"use client";
import type { composeShellState } from "@/components/shell/utils/shell-bootstrap";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useOptionalToast, type ToastItemProps } from "@/components/ui/toast";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { useGroupsLifecycle } from "@/app/(app)/split-groups/hooks/use-groups-lifecycle";
import { useGroupsMembership } from "@/app/(app)/split-groups/hooks/use-groups-membership";
import { useGroupsMutations } from "@/app/(app)/split-groups/hooks/use-groups-mutations";
import { useGroupsReminders } from "@/app/(app)/split-groups/hooks/use-groups-reminders";
import { buildInvitePath } from "@/app/(app)/split-groups/utils/group-ui-helpers";

export function useSplitGroupActions(params: {
  allGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  activeGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  currentUserId?: string;
  initialReminderCooldowns?: ReminderCooldownResource[];
  cycle: string;
  inspectedArchivedId: string | null;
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
  setDepartedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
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
  archiveTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  setArchiveTargetGroup: React.Dispatch<
    React.SetStateAction<
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null
    >
  >;
  deleteTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  setDeleteTargetGroup: React.Dispatch<
    React.SetStateAction<
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null
    >
  >;
  leaveTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  setLeaveTargetGroup: React.Dispatch<
    React.SetStateAction<
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null
    >
  >;
  removeTarget: {
    group: ReturnType<typeof composeSplitGroupViewModel> & {
      isCurrentCycleClosed?: boolean;
      auditLogs?: GroupAuditLogResource[];
    };
    member: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
  } | null;
  setRemoveTarget: React.Dispatch<
    React.SetStateAction<{
      group: ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      };
      member: ReturnType<typeof composeSplitGroupViewModel>["members"][number];
    } | null>
  >;
  closeCycleTargetGroup:
    | (ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      })
    | null;
  setCloseCycleTargetGroup: React.Dispatch<
    React.SetStateAction<
      | (ReturnType<typeof composeSplitGroupViewModel> & {
          isCurrentCycleClosed?: boolean;
          auditLogs?: GroupAuditLogResource[];
        })
      | null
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
}) {
  const [copiedGroupId, setCopiedGroupId] = React.useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = React.useState("");
  const [toasts, setToasts] = React.useState<ToastItemProps[]>([]);
  const toastCounterRef = React.useRef(0);
  const copyTimerRef = React.useRef<number | null>(null);

  const toastContext = useOptionalToast();
  const pushToast = React.useCallback(
    (toast: {
      tone: "success" | "error" | "info" | "warning";
      title: string;
      description: string;
    }) => {
      if (toastContext) {
        toastContext.pushToast(toast);
        return;
      }
      toastCounterRef.current += 1;
      const id = `sg-toast-${toastCounterRef.current}`;
      setToasts((prev) => [...prev, { ...toast, id }]);
    },
    [toastContext],
  );

  const dismissToast = React.useCallback(
    (id: string) => {
      if (toastContext) {
        toastContext.dismissToast(id);
        return;
      }
      setToasts((prev) => prev.filter((item) => item.id !== id));
    },
    [toastContext],
  );

  const subscribeCopyTimerCleanup = React.useCallback(
    () => () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
        copyTimerRef.current = null;
      }
    },
    [],
  );

  React.useSyncExternalStore(
    subscribeCopyTimerCleanup,
    () => 0,
    () => 0,
  );

  const reminders = useGroupsReminders({
    initialReminderCooldowns: params.initialReminderCooldowns,
    pushToast,
  });

  const lifecycle = useGroupsLifecycle({
    inspectedArchivedId: params.inspectedArchivedId,
    setInspectedArchivedId: params.setInspectedArchivedId,
    setViewTab: params.setViewTab,
    setDepartedGroupIds: params.setDepartedGroupIds,
    setGroupOverrides: params.setGroupOverrides,
    archiveTargetGroup: params.archiveTargetGroup,
    setArchiveTargetGroup: params.setArchiveTargetGroup,
    deleteTargetGroup: params.deleteTargetGroup,
    setDeleteTargetGroup: params.setDeleteTargetGroup,
    upsertGroup: params.upsertGroup,
    pushToast,
  });

  const membership = useGroupsMembership({
    allGroups: params.allGroups,
    currentUserId: params.currentUserId,
    cycle: params.cycle,
    setDepartedGroupIds: params.setDepartedGroupIds,
    setGroupOverrides: params.setGroupOverrides,
    leaveTargetGroup: params.leaveTargetGroup,
    setLeaveTargetGroup: params.setLeaveTargetGroup,
    removeTarget: params.removeTarget,
    setRemoveTarget: params.setRemoveTarget,
    closeCycleTargetGroup: params.closeCycleTargetGroup,
    setCloseCycleTargetGroup: params.setCloseCycleTargetGroup,
    pushToast,
  });

  const mutations = useGroupsMutations({
    allGroups: params.allGroups,
    activeGroups: params.activeGroups,
    currentUserId: params.currentUserId,
    setInspectedArchivedId: params.setInspectedArchivedId,
    setViewTab: params.setViewTab,
    setCreatedGroups: params.setCreatedGroups,
    setGroupOverrides: params.setGroupOverrides,
    upsertGroup: params.upsertGroup,
    pushToast,
  });

  const handleCopyInviteLink = React.useCallback(
    async (
      group: ReturnType<typeof composeSplitGroupViewModel> & {
        isCurrentCycleClosed?: boolean;
        auditLogs?: GroupAuditLogResource[];
      },
    ) => {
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
      } catch (err) {
        setCopiedGroupId(null);
        setCopyStatusText("Copy failed");
        pushToast({
          tone: "info",
          title: "Copy failed",
          description:
            err instanceof Error && err.message !== "Clipboard API unavailable"
              ? err.message
              : "Select and copy the invitation link manually.",
        });
        copyTimerRef.current = window.setTimeout(() => {
          setCopyStatusText("");
        }, 2000);
      }
    },
    [pushToast],
  );

  return {
    actionLoading: lifecycle.lifecycleLoading || membership.membershipLoading,
    copiedGroupId,
    copyStatusText,
    restoringGroupId: lifecycle.restoringGroupId,
    sendingReminderKeys: reminders.sendingReminderKeys,
    toasts,
    pushToast,
    dismissToast,
    getActiveCooldown: reminders.getActiveCooldown,
    handleCopyInviteLink,
    handleRatiosSaved: mutations.handleRatiosSaved,
    handleRulesSaved: mutations.handleRulesSaved,
    handleGroupCreated: mutations.handleGroupCreated,
    handleGroupUpdated: mutations.handleGroupUpdated,
    handleArchiveGroupConfirm: lifecycle.handleArchiveGroupConfirm,
    handleRestoreGroup: lifecycle.handleRestoreGroup,
    handleDeleteGroupConfirm: lifecycle.handleDeleteGroupConfirm,
    handleLeaveGroupConfirm: membership.handleLeaveGroupConfirm,
    handleRemoveMemberConfirm: membership.handleRemoveMemberConfirm,
    handleCloseCycleConfirm: membership.handleCloseCycleConfirm,
    handleSendMemberReminder: reminders.handleSendMemberReminder,
    handleSettlementRecorded: mutations.handleSettlementRecorded,
  };
}
