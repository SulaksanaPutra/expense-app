import { z } from "zod";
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
import { ValidationError } from "@/lib/errors";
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

const createGroupGuestInputSchema: z.ZodType<CreateGroupGuestRequest> =
  z.object({
    groupId: z.string().uuid(),
    name: z.string().min(1).max(100),
  });

const claimGroupGuestInputSchema: z.ZodType<ClaimGroupGuestRequest> = z.object({
  groupId: z.string().uuid(),
  guestUserId: z.string().uuid(),
});

const leaveGroupInputSchema: z.ZodType<LeaveGroupRequest> = z.object({
  groupId: z.string().uuid(),
});

const removeGroupMemberInputSchema: z.ZodType<RemoveGroupMemberRequest> =
  z.object({
    groupId: z.string().uuid(),
    targetUserId: z.string().uuid(),
  });

function parseOrThrow<T>(schema: z.ZodType<T>, rawInput: unknown): T {
  const parsed = schema.safeParse(rawInput);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0];
    throw new ValidationError(
      firstIssue?.message || "Validation failed",
      parsed.error.flatten(),
    );
  }
  return parsed.data;
}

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
  rawInput: unknown,
): Promise<CreateGroupGuestResponse> {
  const request = parseOrThrow(createGroupGuestInputSchema, rawInput);
  const output = await createGroupGuest(request);

  const { member, fullName, isGuest } = output;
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
    data: resource,
  };
}

export async function claimGroupGuestController(
  rawInput: unknown,
): Promise<ClaimGroupGuestResponse> {
  const request = parseOrThrow(claimGroupGuestInputSchema, rawInput);
  const output = await claimGroupGuest(request);

  return {
    data: {
      groupId: output.groupId,
      guestUserId: output.guestUserId,
    },
  };
}

export async function leaveGroupController(
  rawInput: unknown,
): Promise<LeaveGroupResponse> {
  const request = parseOrThrow(leaveGroupInputSchema, rawInput);
  const output = await leaveGroup(request);

  const actorId = await getAuthenticatedUserId();
  const summary = `Left ${output.groupName}`;
  const auditLog = await appendGroupAuditLog({
    groupId: output.groupId,
    actorId,
    eventType: "MEMBER_LEFT",
    summary,
    metadata: {
      remainingActiveCount: output.remainingActiveCount,
    },
  }).catch(() => null);

  const auditEntry = mapAuditLogToResource(
    auditLog ??
      buildFallbackAuditEntry({
        groupId: output.groupId,
        actorId,
        eventType: "MEMBER_LEFT",
        summary,
      }),
  );

  return {
    data: {
      groupId: output.groupId,
      groupName: output.groupName,
      groupStatus: output.groupStatus,
      remainingActiveCount: output.remainingActiveCount,
      auditEntry,
    },
  };
}

export async function removeGroupMemberController(
  rawInput: unknown,
): Promise<RemoveGroupMemberResponse> {
  const request = parseOrThrow(removeGroupMemberInputSchema, rawInput);
  const output = await removeGroupMember(request);

  const actorId = await getAuthenticatedUserId();
  const eventType =
    output.transition === "FORMER_MEMBER"
      ? "MEMBER_MARKED_FORMER"
      : "MEMBER_REMOVED";
  const summary =
    output.transition === "FORMER_MEMBER"
      ? "Marked member as FORMER_MEMBER due to unsettled balance"
      : "Removed member from group";

  const auditLog = await appendGroupAuditLog({
    groupId: output.groupId,
    actorId,
    eventType,
    summary,
    metadata: {
      targetUserId: output.targetUserId,
      transition: output.transition,
      netBalanceCents: output.netBalanceCents,
    },
  }).catch(() => null);

  const auditEntry = mapAuditLogToResource(
    auditLog ??
      buildFallbackAuditEntry({
        groupId: output.groupId,
        actorId,
        eventType,
        summary,
      }),
  );

  return {
    data: {
      groupId: output.groupId,
      targetUserId: output.targetUserId,
      transition: output.transition,
      netBalanceCents: output.netBalanceCents,
      groupStatus: output.groupStatus,
      memberShares: output.memberShares,
      auditEntry,
    },
  };
}
