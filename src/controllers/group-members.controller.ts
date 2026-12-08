import { z } from "zod";
import { AuditLogResource, type GroupAuditLogResource } from "@/dto/audit-logs";
import {
  GroupMemberResource,
  LeaveGroupResource,
  RemoveGroupMemberResource,
  type ClaimGroupGuestResponse,
  type CreateGroupGuestResponse,
  type LeaveGroupResponse,
  type RemoveGroupMemberResponse,
} from "@/dto/group-members";
import { parseInput } from "@/lib/validation";
import { appendGroupAuditLog } from "@/services/audit-logs.service";
import {
  claimGroupGuest,
  createGroupGuest,
  leaveGroup,
  removeGroupMember,
} from "@/services/group-members.service";
import { getAuthenticatedUserId } from "@/services/session.service";
import type { GroupAuditLog } from "@/types";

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

function buildAuditEntryResource(entry: GroupAuditLog): GroupAuditLogResource {
  const metadata =
    entry.metadata &&
    typeof entry.metadata === "object" &&
    !Array.isArray(entry.metadata)
      ? (entry.metadata as Record<string, unknown>)
      : undefined;

  const details = Array.isArray(metadata?.details)
    ? metadata.details.map((item) => String(item))
    : [];

  return {
    ...AuditLogResource.from({
      ...entry,
      category: "GOVERNANCE",
      actorName: "Member",
      details,
    }),
    ...(metadata ? { metadata } : {}),
  };
}

export async function createGroupGuestController(
  rawInput: unknown,
): Promise<CreateGroupGuestResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      name: z.string().min(1).max(100),
    }),
    rawInput,
  );
  const output = await createGroupGuest(request);

  const { member, fullName, isGuest } = output;
  const resource: GroupMemberResource = {
    ...GroupMemberResource.from({
      ...member,
      name: fullName,
      email: "",
      paidThisPeriodCents: 0,
      netBalanceCents: 0,
      isCurrentUser: false,
    }),
    shareThisPeriodCents: 0,
    isGuest,
  };

  return {
    data: resource,
  };
}

export async function claimGroupGuestController(
  rawInput: unknown,
): Promise<ClaimGroupGuestResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      guestUserId: z.string().uuid(),
    }),
    rawInput,
  );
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
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
    }),
    rawInput,
  );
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

  const auditEntry = buildAuditEntryResource(
    auditLog ??
      buildFallbackAuditEntry({
        groupId: output.groupId,
        actorId,
        eventType: "MEMBER_LEFT",
        summary,
      }),
  );

  return {
    data: LeaveGroupResource.from({
      ...output,
      auditEntry,
    }),
  };
}

export async function removeGroupMemberController(
  rawInput: unknown,
): Promise<RemoveGroupMemberResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      targetUserId: z.string().uuid(),
    }),
    rawInput,
  );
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

  const auditEntry = buildAuditEntryResource(
    auditLog ??
      buildFallbackAuditEntry({
        groupId: output.groupId,
        actorId,
        eventType,
        summary,
      }),
  );

  return {
    data: RemoveGroupMemberResource.from({
      ...output,
      auditEntry,
    }),
  };
}
