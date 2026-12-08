import type { ActionResult, ApiResponse } from "@/dto/common";
import type {
  EmailInviteResource,
  GroupInviteResource,
  JoinGroupRequest,
  JoinGroupResponse,
  RegenerateGroupInviteRequest,
  RegenerateGroupInviteResponse,
  SendGroupInviteRequest,
  SendGroupInviteResponse,
} from "@/dto/group-invites";
import type { GroupStatus, GroupType, SplitMode } from "@/types";
import { appendGroupAuditLog } from "@/services/audit-logs.service";
import {
  INVITE_TOKEN_TTL_MS,
  joinGroup,
  regenerateGroupInvite,
  sendGroupInvite,
  verifySignedInviteToken,
} from "@/services/group-invites.service";
import { listGroups } from "@/services/groups.service";
import {
  getAuthenticatedMemberships,
  getAuthenticatedProfile,
  getAuthenticatedUserId,
} from "@/services/session.service";

export interface GroupInvitePreviewResource {
  groupId: string;
  name: string;
  slug: string;
  groupType: GroupType;
  status: GroupStatus;
  baseCurrency: string;
  defaultSplitMode: SplitMode;
  activeMemberCount: number;
  alreadyMember: boolean;
  projectedSharePercentage: number;
}

export interface GroupInvitePreviewResult {
  status: "valid" | "invalid";
  code?: string;
  message?: string;
  slug: string;
  isAuthenticated: boolean;
  userEmail: string | null;
  invite?: GroupInvitePreviewResource;
}

export async function sendGroupInviteController(
  request: SendGroupInviteRequest,
): Promise<ActionResult<SendGroupInviteResponse>> {
  const result = await sendGroupInvite(request);
  if (!result.ok) {
    return result;
  }

  const { invite, invitePath } = result.data;
  const resource: EmailInviteResource = {
    id: invite.id,
    groupId: invite.group_id,
    invitedEmail: invite.invited_email,
    status: invite.status,
    expiresAt: invite.expires_at,
    createdAt: invite.created_at,
    invitePath,
  };

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function regenerateGroupInviteController(
  request: RegenerateGroupInviteRequest,
): Promise<ActionResult<RegenerateGroupInviteResponse>> {
  const result = await regenerateGroupInvite(request);
  if (!result.ok) {
    return result;
  }

  await appendGroupAuditLog({
    groupId: request.groupId,
    eventType: "INVITE_LINK_REGENERATED",
    summary: `Regenerated invite link (v${result.data.inviteTokenVersion})`,
    metadata: {
      inviteTokenVersion: result.data.inviteTokenVersion,
    },
  }).catch(() => {});

  const resource: GroupInviteResource = {
    groupId: result.data.groupId,
    slug: result.data.slug,
    inviteToken: result.data.inviteToken,
    inviteTokenVersion: result.data.inviteTokenVersion,
    invitePath: result.data.invitePath,
  };

  return {
    ok: true,
    data: {
      data: resource,
    },
  };
}

export async function joinGroupController(
  request: JoinGroupRequest,
): Promise<ActionResult<JoinGroupResponse>> {
  const result = await joinGroup(request);
  if (!result.ok) {
    return result;
  }

  await appendGroupAuditLog({
    groupId: result.data.groupId,
    eventType: "MEMBER_JOINED",
    summary: `Joined group via invite link (${result.data.slug})`,
    metadata: {
      slug: result.data.slug,
      joinedSharePercentage: result.data.joinedSharePercentage,
    },
  }).catch(() => {});

  return {
    ok: true,
    data: {
      data: {
        groupId: result.data.groupId,
        slug: result.data.slug,
        status: result.data.status,
        joinedSharePercentage: result.data.joinedSharePercentage,
      },
    },
  };
}

export async function getGroupInvitePreviewController(
  slug: string,
  token: string,
): Promise<ActionResult<ApiResponse<GroupInvitePreviewResult>>> {
  const [userId, profile, memberships] = await Promise.all([
    getAuthenticatedUserId(),
    getAuthenticatedProfile(),
    getAuthenticatedMemberships(),
  ]);

  const isAuthenticated = Boolean(userId);
  const userEmail = profile?.email ?? null;

  const verification = verifySignedInviteToken({
    token,
    expectedSlug: slug,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verification.ok) {
    return {
      ok: true,
      data: {
        data: {
          status: "invalid",
          code: verification.code,
          message: verification.message,
          slug,
          isAuthenticated,
          userEmail,
        },
      },
    };
  }

  const groupId = verification.payload.g;
  let groupName = slug;
  let groupType: GroupType = "RESIDENTIAL";
  let groupStatus: GroupStatus = "ACTIVE";
  let baseCurrency = "USD";
  let defaultSplitMode: SplitMode = "EQUAL";

  if (isAuthenticated) {
    const groupsRes = await listGroups({ includeArchived: true });
    if (groupsRes.ok) {
      const matched = groupsRes.data.groups.find(
        (g) => g.id === groupId || g.slug === slug,
      );
      if (matched) {
        groupName = matched.name;
        groupType = matched.group_type;
        groupStatus = matched.status;
        baseCurrency = matched.base_currency;
        defaultSplitMode = matched.default_split_mode;
      }
    }
  }

  const existingMembership = memberships.find((m) => m.group_id === groupId);

  return {
    ok: true,
    data: {
      data: {
        status: "valid",
        slug,
        isAuthenticated,
        userEmail,
        invite: {
          groupId,
          name: groupName,
          slug,
          groupType,
          status: groupStatus,
          baseCurrency,
          defaultSplitMode,
          activeMemberCount: 1,
          alreadyMember: Boolean(existingMembership),
          projectedSharePercentage: existingMembership?.share_percentage ?? 0,
        },
      },
    },
  };
}
