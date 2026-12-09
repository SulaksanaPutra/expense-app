import type { GroupInvitePreviewResult } from "@/dto/group-invites";
import { RecordNotFoundError } from "@/lib/errors";
import { groupInvitesService } from "@/services/group-invites.service";
import { groupMembersService } from "@/services/group-members.service";
import { groupsService } from "@/services/groups.service";
import { sessionService } from "@/services/session.service";
import { usersService } from "@/services/users.service";
import {
  GROUP_AUDIT_EVENT_TYPE,
  GROUP_INVITE_STATUS,
  GROUP_STATUS,
  MEMBER_STATUS,
  SPLIT_MODE,
  type Group,
  type GroupInvite,
  type GroupMember,
} from "@/types";

async function resolveOptionalUserEmail(
  userId: string | null,
): Promise<string | null> {
  if (!userId) {
    return null;
  }
  try {
    const user = await usersService.getById(userId);
    return user.email;
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return null;
    }
    throw err;
  }
}

export async function buildGroupInvitePreview(
  slug: string,
  token: string,
  inviteTokenTtlMs: number,
): Promise<GroupInvitePreviewResult> {
  const userId = await sessionService.getOptionalUserId();
  const userEmail = await resolveOptionalUserEmail(userId);
  const isAuthenticated = Boolean(userId);

  let group: Group;
  try {
    group = await groupsService.getBySlug(slug);
  } catch (err) {
    if (err instanceof RecordNotFoundError) {
      return {
        status: "invalid",
        code: "GROUP_NOT_FOUND",
        message: "This group could not be found.",
        slug,
        isAuthenticated,
        userEmail,
      };
    }
    throw err;
  }

  if (group.status === GROUP_STATUS.ARCHIVED) {
    return {
      status: "invalid",
      code: GROUP_AUDIT_EVENT_TYPE.GROUP_ARCHIVED,
      message:
        "This group has been archived and is no longer accepting new members.",
      slug: group.slug,
      isAuthenticated,
      userEmail,
    };
  }

  const verification = groupInvitesService.verifySignedInviteToken({
    token,
    expectedSlug: group.slug,
    currentVersion: group.invite_token_version,
    maxAgeMs: inviteTokenTtlMs,
  });

  if (!verification.ok) {
    return {
      status: "invalid",
      code: verification.code,
      message: verification.message,
      slug: group.slug,
      isAuthenticated,
      userEmail,
    };
  }

  let inviteRecord: GroupInvite | null = null;
  try {
    inviteRecord = await groupInvitesService.getByToken(token);
  } catch (err) {
    if (!(err instanceof RecordNotFoundError)) {
      throw err;
    }
  }

  if (inviteRecord && inviteRecord.status !== GROUP_INVITE_STATUS.PENDING) {
    return {
      status: "invalid",
      code: "INVITE_NOT_PENDING",
      message: "This invitation is no longer pending.",
      slug: group.slug,
      isAuthenticated,
      userEmail,
    };
  }

  let members: GroupMember[] = [];
  try {
    const membersRes = await groupMembersService.listByGroup(group.id);
    members = membersRes.members;
  } catch (err) {
    if (!(err instanceof RecordNotFoundError)) {
      throw err;
    }
  }

  const activeMembers = members.filter(
    (m) => m.status === MEMBER_STATUS.ACTIVE,
  );
  const activeMemberCount = activeMembers.length;
  const existingMember = userId
    ? activeMembers.find((m) => m.user_id === userId)
    : undefined;
  const alreadyMember = Boolean(existingMember);

  let projectedSharePercentage = 0;
  if (alreadyMember && existingMember) {
    projectedSharePercentage = existingMember.share_percentage;
  } else if (group.split_mode === SPLIT_MODE.EQUAL) {
    projectedSharePercentage =
      Math.round((100 / (activeMemberCount + 1)) * 100) / 100;
  } else if (group.split_mode === SPLIT_MODE.SHARES) {
    const totalShares =
      activeMembers.reduce((sum, m) => sum + (m.share_units || 1), 0) + 1;
    projectedSharePercentage = Math.round((100 / totalShares) * 100) / 100;
  }

  return {
    status: "valid",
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
  };
}
