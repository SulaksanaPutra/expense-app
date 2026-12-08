import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
import {
  EmailInviteResource,
  GroupInviteResource,
  JoinGroupResource,
  type GroupInvitePreviewResult,
  type JoinGroupResponse,
  type RegenerateGroupInviteResponse,
  type SendGroupInviteResponse,
} from "@/dto/group-invites";
import { parseInput } from "@/lib/validation";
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
import type { GroupStatus, GroupType, SplitMode } from "@/types";

export async function sendGroupInviteController(
  rawInput: unknown,
): Promise<SendGroupInviteResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
      email: z.string().email(),
    }),
    rawInput,
  );
  const output = await sendGroupInvite(request);

  return {
    data: EmailInviteResource.from({
      ...output.invite,
      created_at: output.invite.created_at ?? new Date().toISOString(),
      invitePath: output.invitePath,
    }),
  };
}

export async function regenerateGroupInviteController(
  rawInput: unknown,
): Promise<RegenerateGroupInviteResponse> {
  const request = parseInput(
    z.object({
      groupId: z.string().uuid(),
    }),
    rawInput,
  );
  const output = await regenerateGroupInvite(request);

  await appendGroupAuditLog({
    groupId: request.groupId,
    eventType: "INVITE_LINK_REGENERATED",
    summary: `Regenerated invite link (v${output.inviteTokenVersion})`,
    metadata: {
      inviteTokenVersion: output.inviteTokenVersion,
    },
  }).catch(() => {});

  return {
    data: GroupInviteResource.from({
      groupId: output.groupId,
      slug: output.slug,
      inviteToken: output.inviteToken,
      inviteTokenVersion: output.inviteTokenVersion,
      invitePath: output.invitePath,
    }),
  };
}

export async function joinGroupController(
  rawInput: unknown,
): Promise<JoinGroupResponse> {
  const request = parseInput(
    z.object({
      slug: z.string().min(1),
      token: z.string().min(1),
    }),
    rawInput,
  );
  const output = await joinGroup(request);

  await appendGroupAuditLog({
    groupId: output.groupId,
    eventType: "MEMBER_JOINED",
    summary: `Joined group via invite link (${output.slug})`,
    metadata: {
      slug: output.slug,
      joinedSharePercentage: output.joinedSharePercentage,
    },
  }).catch(() => {});

  return {
    data: JoinGroupResource.from({
      groupId: output.groupId,
      slug: output.slug,
      status: output.status,
      joinedSharePercentage: output.joinedSharePercentage,
    }),
  };
}

export async function getGroupInvitePreviewController(
  rawInput: unknown,
): Promise<ApiResponse<GroupInvitePreviewResult>> {
  const { slug, token } = parseInput(
    z.object({
      slug: z.string().min(1),
      token: z.string().min(1),
    }),
    rawInput,
  );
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
      data: {
        status: "invalid",
        code: verification.code,
        message: verification.message,
        slug,
        isAuthenticated,
        userEmail,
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
    const groupsOut = await listGroups({ includeArchived: true }).catch(
      () => null,
    );
    if (groupsOut) {
      const matched = groupsOut.groups.find(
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
  };
}
