"use client";

import * as React from "react";
import type { ToastItem } from "@/components/ui/Toast";
import type { ShellGroupSummary } from "@/components/shell/types";
import type { GroupResource } from "@/dto/groups";
import type { ReminderCooldownResource } from "@/dto/reminders";
import { useGroupsLifecycle } from "@/app/(app)/split-groups/hooks/use-groups-lifecycle";
import { useGroupsMembership } from "@/app/(app)/split-groups/hooks/use-groups-membership";
import { useGroupsMutations } from "@/app/(app)/split-groups/hooks/use-groups-mutations";
import { useGroupsReminders } from "@/app/(app)/split-groups/hooks/use-groups-reminders";
import { buildInviteJoinUrl } from "../utils/group-ui-helpers";
import type {
  GroupViewTab,
  SplitGroupMemberView,
  SplitGroupViewModel,
  ToastPayload,
} from "../utils/types";

export function buildInvitePath(
  group: Pick<GroupResource, "slug" | "inviteToken">,
): string {
  if (!group.inviteToken) return "";
  const origin =
    typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://ledgersplit.app";
  return buildInviteJoinUrl(group.slug, group.inviteToken, origin);
}

export interface UseSplitGroupActionsParams {
  allGroups: SplitGroupViewModel[];
  activeGroups: SplitGroupViewModel[];
  currentUserId?: string;
  initialReminderCooldowns?: ReminderCooldownResource[];
  cycle: string;
  inspectedArchivedId: string | null;
  setInspectedArchivedId: React.Dispatch<React.SetStateAction<string | null>>;
  setViewTab: React.Dispatch<React.SetStateAction<GroupViewTab>>;
  setCreatedGroups: React.Dispatch<React.SetStateAction<SplitGroupViewModel[]>>;
  setDepartedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
  setGroupOverrides: React.Dispatch<
    React.SetStateAction<Record<string, Partial<SplitGroupViewModel>>>
  >;
  archiveTargetGroup: SplitGroupViewModel | null;
  setArchiveTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupViewModel | null>
  >;
  deleteTargetGroup: SplitGroupViewModel | null;
  setDeleteTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupViewModel | null>
  >;
  leaveTargetGroup: SplitGroupViewModel | null;
  setLeaveTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupViewModel | null>
  >;
  removeTarget: {
    group: SplitGroupViewModel;
    member: SplitGroupMemberView;
  } | null;
  setRemoveTarget: React.Dispatch<
    React.SetStateAction<{
      group: SplitGroupViewModel;
      member: SplitGroupMemberView;
    } | null>
  >;
  closeCycleTargetGroup: SplitGroupViewModel | null;
  setCloseCycleTargetGroup: React.Dispatch<
    React.SetStateAction<SplitGroupViewModel | null>
  >;
  upsertGroup: (
    group: ShellGroupSummary,
    options?: { activate?: boolean },
  ) => void;
}

export function useSplitGroupActions(params: UseSplitGroupActionsParams) {
  const [copiedGroupId, setCopiedGroupId] = React.useState<string | null>(null);
  const [copyStatusText, setCopyStatusText] = React.useState("");
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const toastCounterRef = React.useRef(0);
  const copyTimerRef = React.useRef<number | null>(null);

  const pushToast = React.useCallback((toast: ToastPayload) => {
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
    async (group: SplitGroupViewModel) => {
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
