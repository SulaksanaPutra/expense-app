import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  EmailInviteResource,
  JoinGroupResource,
  type GroupInvitePreviewResult,
  type JoinGroupResponse,
  type SendGroupInviteResponse,
} from "@/dto/group-invites";
import {
  AccessDeniedError,
  DomainConflictError,
  RecordNotFoundError,
  ValidationDomainError,
} from "@/lib/errors";
import { parseInput } from "@/lib/validation";
import { groupInvitesService } from "@/services/group-invites.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  type GroupInvite,
  type GroupMember,
} from "@/types";
import { buildGroupInvitePreview } from "./group-invite-preview.helper";

const INVITE_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

async function requireActiveAdmin(
  groupId: string,
  userId: string,
): Promise<GroupMember> {
  const membership = await groupMembersService.getByGroupAndUser(groupId, userId);
  if (
    membership.status !== MEMBER_STATUS.ACTIVE ||
    membership.role !== MEMBER_ROLE.ADMIN
  ) {
    throw new AccessDeniedError({ code: "GROUP_ADMIN_REQUIRED" });
  }
  return membership;
}

async function preview(
  rawInput: unknown,
): Promise<ApiResponse<GroupInvitePreviewResult>> {
  const request = parseInput(
    z.object({
      slug: z.string().trim().min(1),
      token: z.string().optional().default(""),
    }),
    rawInput,
  );

  const data = await buildGroupInvitePreview(
    request.slug,
    request.token,
    INVITE_TOKEN_TTL_MS,
  );
  return { data };
}

async function list(
  rawInput: unknown,
): Promise<
  ApiResponse<
    EmailInviteResource[],
    { groupId?: string; totalCount?: number }
  >
> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  const membership = await groupMembersService.getByGroupAndUser(
    request.groupId,
    userId,
  );
  if (membership.status !== MEMBER_STATUS.ACTIVE) {
    throw new AccessDeniedError({ code: "GROUP_MEMBER_REQUIRED" });
  }
  const group = await groupsService.getById(request.groupId);

  let output: { invites: GroupInvite[]; totalCount: number };
  try {
    output = await groupInvitesService.listByGroup(request.groupId, request);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        data: [],
        meta: {
          groupId: request.groupId,
          totalCount: 0,
        },
      };
    }
    throw err;
  }

  return {
    data: EmailInviteResource.fromMany(
      output.invites.map((invite) => ({
        ...invite,
        invitePath: groupInvitesService.buildInvitePath(group.slug, invite.token),
      })),
    ),
    meta: {
      groupId: request.groupId,
      totalCount: output.totalCount,
    },
  };
}

async function create(rawInput: unknown): Promise<SendGroupInviteResponse> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      email: z.string().trim().email(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await requireActiveAdmin(request.groupId, userId);

  const group = await groupsService.getById(request.groupId);
  if (group.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({ code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED });
  }

  const nowMs = Date.now();
  const token = groupInvitesService.createSignedInviteToken({
    groupId: group.id,
    slug: group.slug,
    version: group.invite_token_version,
    issuedAtMs: nowMs,
    expiresInMs: INVITE_TOKEN_TTL_MS,
  });

  const invite = await groupInvitesService.create({
    group_id: group.id,
    invited_email: request.email.toLowerCase(),
    invited_by: userId,
    token,
    status: GROUP_INVITE_STATUS.PENDING,
    expires_at: new Date(nowMs + INVITE_TOKEN_TTL_MS).toISOString(),
  });

  return {
    data: EmailInviteResource.from({
      ...invite,
      invitePath: groupInvitesService.buildInvitePath(group.slug, invite.token),
    }),
  };
}

async function revoke(
  rawInput: unknown,
): Promise<ApiResponse<EmailInviteResource>> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      inviteId: z.uuid(),
    }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await requireActiveAdmin(request.groupId, userId);

  const [group, revoked] = await Promise.all([
    groupsService.getById(request.groupId),
    groupInvitesService.revoke(request.groupId, request.inviteId),
  ]);

  return {
    data: EmailInviteResource.from({
      ...revoked,
      invitePath: groupInvitesService.buildInvitePath(
        group.slug,
        revoked.token,
      ),
    }),
  };
}

async function accept(rawInput: unknown): Promise<JoinGroupResponse> {
  const request = parseInput(
    z.object({
      slug: z.string().trim().min(1),
      token: z.string().trim().min(1),
    }),
    rawInput,
  );

  const [userId, group] = await Promise.all([
    sessionService.getUserId(),
    groupsService.getBySlug(request.slug),
  ]);

  if (group.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({ code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED });
  }

  const verification = groupInvitesService.verifySignedInviteToken({
    token: request.token,
    expectedSlug: group.slug,
    currentVersion: group.invite_token_version,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verification.ok) {
    throw new ValidationDomainError({ code: verification.code });
  }

  let invite: GroupInvite | null;
  try {
    invite = await groupInvitesService.getByToken(request.token);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      invite = null;
    } else {
      throw err;
    }
  }

  if (invite && invite.status !== GROUP_INVITE_STATUS.PENDING) {
    throw new DomainConflictError({ code: "INVITE_NOT_PENDING" });
  }

  let member: GroupMember;
  try {
    member = await groupMembersService.getByGroupAndUser(group.id, userId);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      member = await groupMembersService.add({
        group_id: group.id,
        user_id: userId,
        role: MEMBER_ROLE.MEMBER,
        status: MEMBER_STATUS.ACTIVE,
      });
    } else {
      throw err;
    }
  }

  if (invite) {
    await groupInvitesService.accept(invite.id);
  }

  return {
    data: JoinGroupResource.from({
      groupId: group.id,
      slug: group.slug,
      status: group.status,
      joinedSharePercentage: member.share_percentage,
    }),
  };
}

export const groupInvitesController = {
  preview,
  list,
  create,
  revoke,
  accept,
};
