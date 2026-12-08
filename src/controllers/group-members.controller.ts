import type { ActionResult } from "@/dto/common";
import type {
  ClaimGroupGuestRequest,
  ClaimGroupGuestResponse,
  CreateGroupGuestRequest,
  CreateGroupGuestResponse,
  GroupMemberResource,
  LeaveGroupRequest,
  LeaveGroupResponse,
  RemoveGroupMemberRequest,
  RemoveGroupMemberResponse,
} from "@/dto/group-members";
import { appendGroupAuditLog } from "@/services/audit-logs.service";
import {
  claimGroupGuest,
  createGroupGuest,
  leaveGroup,
  removeGroupMember,
} from "@/services/group-members.service";
import { getAuthenticatedUserId } from "@/services/session.service";
import type { GroupAuditLog } from "@/types";
import { mapAuditLogToResource } from "./audit-logs.controller";

function buildFallbackAuditEntry(params: {
  groupId: string;
  actorId: string | null;
  eventType: GroupAuditLog["event_type"];
  summary: string;
}): GroupAuditLog {
  return {
    id: crypto.randomUUID(),
    group_id: params.groupId,
    actor_id: params.actorId,
    event_type: params.eventType,
    summary: params.summary,
    metadata: {},
    created_at: new Date().toISOString(),
  };
}

export async function createGroupGuestController(
  request: CreateGroupGuestRequest,
): Promise<ActionResult<CreateGroupGuestResponse>> {
  const result = await createGroupGuest(request);
  if (!result.ok) {
    return result;
  }

  const { member, fullName, isGuest } = result.data;
  const resource: GroupMemberResource = {
    userId: member.user_id,
    name: fullName,
    email: "",
    role: member.role,
    status: member.status,
    sharePercentage: member.share_percentage,
    shareUnits: member.share_units,
    paidThisPeriodCents: 0,
    shareThisPeriodCents: 0,
    netBalanceCents: 0,
    isCurrentUser: false,
    isGuest,
  };

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function claimGroupGuestController(
  request: ClaimGroupGuestRequest,
): Promise<ActionResult<ClaimGroupGuestResponse>> {
  const result = await claimGroupGuest(request);
  if (!result.ok) {
    return result;
  }

  return {
    ok: true,
    data: {
      data: {
        groupId: result.data.groupId,
        guestUserId: result.data.guestUserId,
      },
    },
  };
}

export async function leaveGroupController(
  request: LeaveGroupRequest,
): Promise<ActionResult<LeaveGroupResponse>> {
  const result = await leaveGroup(request);
  if (!result.ok) {
    return result;
  }

  const actorId = await getAuthenticatedUserId();
  const summary = `Left ${result.data.groupName}`;
  const auditRes = await appendGroupAuditLog({
    groupId: result.data.groupId,
    actorId,
    eventType: "MEMBER_LEFT",
    summary,
    metadata: {
      remainingActiveCount: result.data.remainingActiveCount,
    },
  }).catch(() => null);

  const auditEntry = mapAuditLogToResource(
    auditRes?.ok
      ? auditRes.data
      : buildFallbackAuditEntry({
          groupId: result.data.groupId,
          actorId,
          eventType: "MEMBER_LEFT",
          summary,
        }),
  );

  return {
    ok: true,
    data: {
      data: {
        groupId: result.data.groupId,
        groupName: result.data.groupName,
        groupStatus: result.data.groupStatus,
        remainingActiveCount: result.data.remainingActiveCount,
        auditEntry,
      },
    },
  };
}

export async function removeGroupMemberController(
  request: RemoveGroupMemberRequest,
): Promise<ActionResult<RemoveGroupMemberResponse>> {
  const result = await removeGroupMember(request);
  if (!result.ok) {
    return result;
  }

  const actorId = await getAuthenticatedUserId();
  const eventType =
    result.data.transition === "FORMER_MEMBER"
      ? "MEMBER_MARKED_FORMER"
      : "MEMBER_REMOVED";
  const summary =
    result.data.transition === "FORMER_MEMBER"
      ? "Marked member as FORMER_MEMBER due to unsettled balance"
      : "Removed member from group";

  const auditRes = await appendGroupAuditLog({
    groupId: result.data.groupId,
    actorId,
    eventType,
    summary,
    metadata: {
      targetUserId: result.data.targetUserId,
      transition: result.data.transition,
      netBalanceCents: result.data.netBalanceCents,
    },
  }).catch(() => null);

  const auditEntry = mapAuditLogToResource(
    auditRes?.ok
      ? auditRes.data
      : buildFallbackAuditEntry({
          groupId: result.data.groupId,
          actorId,
          eventType,
          summary,
        }),
  );

  return {
    ok: true,
    data: {
      data: {
        groupId: result.data.groupId,
        targetUserId: result.data.targetUserId,
        transition: result.data.transition,
        netBalanceCents: result.data.netBalanceCents,
        groupStatus: result.data.groupStatus,
        memberShares: result.data.memberShares,
        auditEntry,
      },
    },
  };
}
