import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  EmailInviteResource,
  JoinGroupResource,
  type GroupInvitePreviewStatusResource,
  type JoinGroupResponse,
  type SendGroupInviteResponse,
} from "@/dto/group-invites";
import { assertActiveGroupAdmin, assertActiveGroupMember } from "@/lib/auth/guards";
import { DomainConflictError, RecordNotFoundError, ValidationDomainError } from "@/lib/errors";
import { createSignedInviteToken, verifySignedInviteToken } from "@/lib/security/invite-token";
import { parseInput } from "@/lib/validation";
import { groupInvitesService } from "@/services/group-invites.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_INVITE_DEFAULTS,
  GROUP_INVITE_ERROR_CODES,
  GROUP_INVITE_PREVIEW_STATUS,
  GROUP_INVITE_STATUS,
  GROUP_MEMBER_ERROR_CODES,
  GROUP_STATUS,
  MEMBER_ROLE,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupInvite,
  type GroupMember,
} from "@/types";

const INVITE_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function buildInvitePath(slug: string, token: string): string {
  return `/join/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`;
}

async function findOptionalInviteByToken(token: string): Promise<GroupInvite | null> {
  try {
    return await groupInvitesService.getByToken(token);
  } catch (err) {
    if (err instanceof RecordNotFoundError) return null;
    throw err;
  }
}

async function preview(
  rawInput: unknown,
): Promise<ApiResponse<GroupInvitePreviewStatusResource>> {
  const request = parseInput(
    z.object({
      slug: z.string().trim().min(1),
      token: z.string().optional().default(""),
    }),
    rawInput,
  );

  const currentUserId = await sessionService.getOptionalUserId();
  let userEmail: string | null = null;
  if (currentUserId) {
    try {
      const user = await usersService.getById(currentUserId);
      userEmail = user.email;
    } catch (err) {
      if (!(err instanceof RecordNotFoundError)) throw err;
    }
  }

  const isAuthenticated = Boolean(currentUserId);
  const invalid = (
    code: string,
    message: string,
    resolvedSlug: string,
  ): ApiResponse<GroupInvitePreviewStatusResource> => ({
    data: {
      status: GROUP_INVITE_PREVIEW_STATUS.INVALID,
      code,
      message,
      slug: resolvedSlug,
      isAuthenticated,
      userEmail,
    },
  });

  let group: Group;
  try {
    group = await groupsService.getBySlug(request.slug);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return invalid(
        GROUP_INVITE_ERROR_CODES.GROUP_NOT_FOUND,
        GROUP_INVITE_ERROR_CODES.GROUP_NOT_FOUND,
        request.slug,
      );
    }
    throw err;
  }

  if (group.status === GROUP_STATUS.ARCHIVED) {
    return invalid(
      GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      group.slug,
    );
  }

  const verification = verifySignedInviteToken({
    token: request.token,
    expectedSlug: group.slug,
    currentVersion: group.invite_token_version,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verification.ok) {
    return invalid(verification.code, verification.message, group.slug);
  }

  const inviteRecord = await findOptionalInviteByToken(request.token);
  if (inviteRecord && inviteRecord.status !== GROUP_INVITE_STATUS.PENDING) {
    return invalid(
      GROUP_INVITE_ERROR_CODES.INVITE_NOT_PENDING,
      GROUP_INVITE_ERROR_CODES.INVITE_NOT_PENDING,
      group.slug,
    );
  }

  let existingMember: GroupMember | null = null;
  try {
    const candidate = await groupMembersService.getByGroupAndUser(
      group.id,
      currentUserId ?? GROUP_INVITE_DEFAULTS.NIL_UUID,
    );
    if (candidate.status === MEMBER_STATUS.ACTIVE) {
      existingMember = candidate;
    }
  } catch (err) {
    if (!(err instanceof RecordNotFoundError)) throw err;
  }

  const { members } = await groupMembersService.listByGroup(group.id, { page: 1, pageSize: 100 });
  const activeMembers = members.filter((m) => m.status === MEMBER_STATUS.ACTIVE);
  const activeMemberCount = activeMembers.length;
  const resolvedMember =
    existingMember ?? (currentUserId ? activeMembers.find((m) => m.user_id === currentUserId) : undefined);
  const alreadyMember = Boolean(resolvedMember);

  let projectedSharePercentage = 0;
  if (alreadyMember && resolvedMember) {
    projectedSharePercentage = resolvedMember.share_percentage;
  } else if (group.split_mode === SPLIT_MODE.EQUAL) {
    projectedSharePercentage = Math.round((100 / (activeMemberCount + 1)) * 100) / 100;
  } else if (group.split_mode === SPLIT_MODE.SHARES) {
    const totalShares = activeMembers.reduce((sum, m) => sum + (m.share_units || 1), 0) + 1;
    projectedSharePercentage = Math.round((100 / totalShares) * 100) / 100;
  }

  return {
    data: {
      status: GROUP_INVITE_PREVIEW_STATUS.VALID,
      slug: group.slug,
      isAuthenticated,
      userEmail,
      invite: {
        groupId: group.id,
        name: group.name,
        slug: group.slug,
        groupType: group.group_type,
        status: group.status,
        baseCurrency: group.base_currency,
        splitMode: group.split_mode,
        activeMemberCount,
        alreadyMember,
        projectedSharePercentage,
      },
    },
  };
}

async function list(
  rawInput: unknown,
): Promise<ApiResponse<EmailInviteResource[], { groupId?: string; totalCount?: number }>> {
  const request = parseInput(
    z.object({
      groupId: z.uuid(),
      page: z.coerce.number().int().positive().optional(),
      pageSize: z.coerce.number().int().positive().optional(),
    }),
    rawInput,
  );

  await assertActiveGroupMember(
    () => sessionService.getUserId(),
    (userId) => groupMembersService.getByGroupAndUser(request.groupId, userId),
  );
  const group = await groupsService.getById(request.groupId);
  const output = await groupInvitesService.listByGroup(request.groupId, request);

  return {
    data: EmailInviteResource.fromMany(
      output.invites.map((invite) => ({
        ...invite,
        invitePath: buildInvitePath(group.slug, invite.token),
      })),
    ),
    meta: { groupId: request.groupId, totalCount: output.totalCount },
  };
}

async function create(rawInput: unknown): Promise<SendGroupInviteResponse> {
  const request = parseInput(
    z.object({ groupId: z.uuid(), email: z.string().trim().email() }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const group = await groupsService.getById(request.groupId);
  if (group.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({ code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED });
  }

  const nowMs = Date.now();
  const token = createSignedInviteToken({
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
      invitePath: buildInvitePath(group.slug, invite.token),
    }),
  };
}

async function revoke(rawInput: unknown): Promise<ApiResponse<EmailInviteResource>> {
  const request = parseInput(
    z.object({ groupId: z.uuid(), inviteId: z.uuid() }),
    rawInput,
  );

  const userId = await sessionService.getUserId();
  await assertActiveGroupAdmin(
    () => groupMembersService.getByGroupAndUser(request.groupId, userId),
    GROUP_MEMBER_ERROR_CODES.GROUP_ADMIN_REQUIRED,
  );

  const [group, revoked] = await Promise.all([
    groupsService.getById(request.groupId),
    groupInvitesService.revoke(request.groupId, request.inviteId),
  ]);

  return {
    data: EmailInviteResource.from({
      ...revoked,
      invitePath: buildInvitePath(group.slug, revoked.token),
    }),
  };
}

async function accept(rawInput: unknown): Promise<JoinGroupResponse> {
  const request = parseInput(
    z.object({ slug: z.string().trim().min(1), token: z.string().trim().min(1) }),
    rawInput,
  );

  const [userId, group] = await Promise.all([
    sessionService.getUserId(),
    groupsService.getBySlug(request.slug),
  ]);

  if (group.status === GROUP_STATUS.ARCHIVED) {
    throw new DomainConflictError({ code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED });
  }

  const verification = verifySignedInviteToken({
    token: request.token,
    expectedSlug: group.slug,
    currentVersion: group.invite_token_version,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verification.ok) {
    throw new ValidationDomainError({ code: verification.code });
  }

  const invite = await findOptionalInviteByToken(request.token);
  if (invite && invite.status !== GROUP_INVITE_STATUS.PENDING) {
    throw new DomainConflictError({ code: GROUP_INVITE_ERROR_CODES.INVITE_NOT_PENDING });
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

export const groupInvitesController = { preview, list, create, revoke, accept };
