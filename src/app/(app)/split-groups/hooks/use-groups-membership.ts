"use client";
import type { composeSplitGroupViewModel } from "@/app/(app)/split-groups/utils/types";
import type { GroupAuditLogResource } from "@/dto/audit-logs";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useOptionalGroupState } from "@/components/shared/group-state-provider";
import type {
  CloseBillingCycleRequest,
  CloseBillingCycleResource,
} from "@/dto/billing-cycles";
import { invalidateGroupDomain } from "@/lib/query/group-keys";
import { parseJsonSafe, fetchResponse} from "@/utils/http";
import { formatCycleLabel } from "@/utils/url-state";

export function useGroupsMembership({
  allGroups,
  currentUserId,
  cycle,
  setDepartedGroupIds,
  setGroupOverrides,
  leaveTargetGroup,
  setLeaveTargetGroup,
  removeTarget,
  setRemoveTarget,
  closeCycleTargetGroup,
  setCloseCycleTargetGroup,
  pushToast,
}: {
  allGroups: (ReturnType<typeof composeSplitGroupViewModel> & {
    isCurrentCycleClosed?: boolean;
    auditLogs?: GroupAuditLogResource[];
  })[];
  currentUserId?: string;
  cycle: string;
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
  pushToast: (toast: {
    tone: "success" | "error" | "info" | "warning";
    title: string;
    description: string;
  }) => void;
}) {
  const queryClient = useQueryClient();
  const groupState = useOptionalGroupState();
  const [membershipLoading, setMembershipLoading] = React.useState(false);
  const lockRef = React.useRef(false);

  const handleLeaveGroupConfirm = React.useCallback(async () => {
    if (!leaveTargetGroup || lockRef.current) return;
    const selfUserId =
      leaveTargetGroup.members.find((m) => m.isCurrentUser)?.userId ??
      currentUserId;
    if (!selfUserId) {
      pushToast({
        tone: "error",
        title: "Cannot leave group",
        description: "Unable to resolve your membership ID.",
      });
      return;
    }
    lockRef.current = true;
    setMembershipLoading(true);
    try {
      const response = await fetchResponse(
        `/api/group-members/${encodeURIComponent(selfUserId)}?groupId=${encodeURIComponent(leaveTargetGroup.id)}`,
        { method: "DELETE" },
      );
      const payload = await parseJsonSafe<{
        error?: string;
      }>(response, {}, "use-groups-membership:leave");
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
      groupState?.removeGroupFromCache(departedId);
      setLeaveTargetGroup(null);
      pushToast({
        tone: "success",
        title: "Left split group",
        description: `You have departed ${departedName}.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: departedId,
        userId: currentUserId,
        scope: "all",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Network error",
        description:
          err instanceof Error
            ? err.message
            : "Unable to leave group. Please try again.",
      });
    } finally {
      lockRef.current = false;
      setMembershipLoading(false);
    }
  }, [
    currentUserId,
    groupState,
    leaveTargetGroup,
    pushToast,
    queryClient,
    setDepartedGroupIds,
    setLeaveTargetGroup,
  ]);

  const handleRemoveMemberConfirm = React.useCallback(async () => {
    if (!removeTarget || lockRef.current) return;
    const { group, member } = removeTarget;
    lockRef.current = true;
    setMembershipLoading(true);
    try {
      const response = await fetchResponse(
        `/api/group-members/${encodeURIComponent(member.userId)}?groupId=${encodeURIComponent(group.id)}`,
        { method: "DELETE" },
      );
      const payload = await parseJsonSafe<{
        data?: { groupId: string; userId: string };
        error?: string;
      }>(response, {}, "use-groups-membership:removeMember");
      if (!response.ok || !payload.data) {
        pushToast({
          tone: "error",
          title: "Could not remove member",
          description:
            payload.error || "Failed to remove member. Please try again.",
        });
        return;
      }

      const hadBalance = member.balanceCents !== 0;
      setGroupOverrides((prev) => {
        const current = allGroups.find((g) => g.id === group.id) ?? group;
        const nextMembers = hadBalance
          ? current.members.map((m) =>
              m.userId === member.userId
                ? {
                    ...m,
                    status: "FORMER_MEMBER" as const,
                    role: "MEMBER" as const,
                    sharePercentage: 0,
                  }
                : m,
            )
          : current.members.filter((m) => m.userId !== member.userId);
        return {
          ...prev,
          [group.id]: {
            ...prev[group.id],
            members: nextMembers,
          },
        };
      });

      setRemoveTarget(null);
      pushToast({
        tone: "success",
        title: hadBalance
          ? "Member transitioned to Former Member"
          : "Member removed",
        description: hadBalance
          ? `${member.user.fullName} is excluded from future splits and can still settle remaining balances.`
          : `${member.user.fullName} has been removed from ${group.name}.`,
      });
      void invalidateGroupDomain(queryClient, {
        groupId: group.id,
        userId: currentUserId,
        scope: "all",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Network error",
        description:
          err instanceof Error
            ? err.message
            : "Could not remove member. Please try again.",
      });
    } finally {
      lockRef.current = false;
      setMembershipLoading(false);
    }
  }, [
    allGroups,
    currentUserId,
    pushToast,
    queryClient,
    removeTarget,
    setGroupOverrides,
    setRemoveTarget,
  ]);

  const handleCloseCycleConfirm = React.useCallback(async () => {
    if (!closeCycleTargetGroup || lockRef.current) return;
    lockRef.current = true;
    setMembershipLoading(true);
    try {
      const requestBody: CloseBillingCycleRequest = {
        groupId: closeCycleTargetGroup.id,
        cycleSlug: cycle,
        billingCycleAnchorDay: closeCycleTargetGroup.billingCycleAnchorDay,
      };
      const response = await fetchResponse("/api/billing-cycles/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      const payload = await parseJsonSafe<{
        data?: CloseBillingCycleResource;
        error?: string;
      }>(response, {}, "use-groups-membership:closeCycle");
      if (!response.ok || !payload.data) {
        pushToast({
          tone: "error",
          title: "Close cycle failed",
          description: payload.error || "Unable to close billing cycle.",
        });
        return;
      }

      const lockedCount = payload.data.lockedExpenseCount ?? 0;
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
      const closedGroupId = closeCycleTargetGroup.id;
      setCloseCycleTargetGroup(null);
      void invalidateGroupDomain(queryClient, {
        groupId: closedGroupId,
        cycle,
        userId: currentUserId,
        scope: "metrics",
      });
    } catch (err) {
      pushToast({
        tone: "error",
        title: "Network error",
        description:
          err instanceof Error
            ? err.message
            : "Unable to close billing cycle. Please try again.",
      });
    } finally {
      lockRef.current = false;
      setMembershipLoading(false);
    }
  }, [
    closeCycleTargetGroup,
    currentUserId,
    cycle,
    pushToast,
    queryClient,
    setCloseCycleTargetGroup,
    setGroupOverrides,
  ]);

  return {
    membershipLoading,
    handleLeaveGroupConfirm,
    handleRemoveMemberConfirm,
    handleCloseCycleConfirm,
  };
}
