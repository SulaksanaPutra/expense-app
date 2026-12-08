"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { CloseBillingCycleResource } from "@/dto/billing-cycles";
import { formatCycleLabel } from "@/utils/url-state";
import type {
  SplitGroupMemberView,
  SplitGroupViewModel,
  ToastPayload,
} from "@/app/(app)/split-groups/components/types";

export interface UseGroupsMembershipParams {
  allGroups: SplitGroupViewModel[];
  currentUserId?: string;
  cycle: string;
  setDepartedGroupIds: React.Dispatch<React.SetStateAction<string[]>>;
  setGroupOverrides: React.Dispatch<
    React.SetStateAction<Record<string, Partial<SplitGroupViewModel>>>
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
  pushToast: (toast: ToastPayload) => void;
}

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
}: UseGroupsMembershipParams) {
  const router = useRouter();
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
      const response = await fetch(
        `/api/group-members/${encodeURIComponent(selfUserId)}?groupId=${encodeURIComponent(leaveTargetGroup.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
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
    leaveTargetGroup,
    pushToast,
    router,
    setDepartedGroupIds,
    setLeaveTargetGroup,
  ]);

  const handleRemoveMemberConfirm = React.useCallback(async () => {
    if (!removeTarget || lockRef.current) return;
    const { group, member } = removeTarget;
    lockRef.current = true;
    setMembershipLoading(true);
    try {
      const response = await fetch(
        `/api/group-members/${encodeURIComponent(member.userId)}?groupId=${encodeURIComponent(group.id)}`,
        { method: "DELETE" },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        data?: { groupId: string; userId: string };
        error?: string;
      };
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
      router.refresh();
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
    pushToast,
    removeTarget,
    router,
    setGroupOverrides,
    setRemoveTarget,
  ]);

  const handleCloseCycleConfirm = React.useCallback(async () => {
    if (!closeCycleTargetGroup || lockRef.current) return;
    lockRef.current = true;
    setMembershipLoading(true);
    try {
      const response = await fetch("/api/billing-cycles/close", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          groupId: closeCycleTargetGroup.id,
          cycleSlug: cycle,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as {
        data?: CloseBillingCycleResource;
        error?: string;
      };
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
      setCloseCycleTargetGroup(null);
      router.refresh();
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
    cycle,
    pushToast,
    router,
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
