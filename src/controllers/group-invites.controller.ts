import { z } from "zod";
import type { ApiResponse } from "@/dto/common";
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
import { ValidationError } from "@/lib/errors";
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

const sendGroupInviteInputSchema: z.ZodType<SendGroupInviteRequest> = z.object({
  groupId: z.string().uuid(),
  email: z.string().email(),
});

const regenerateGroupInviteInputSchema: z.ZodType<RegenerateGroupInviteRequest> =
  z.object({
    groupId: z.string().uuid(),
  });

const joinGroupInputSchema: z.ZodType<JoinGroupRequest> = z.object({
  slug: z.string().min(1),
  token: z.string().min(1),
});

const getGroupInvitePreviewInputSchema = z.object({
  slug: z.string().min(1),
  token: z.string().min(1),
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
  rawInput: unknown,
): Promise<SendGroupInviteResponse> {
  const request = parseOrThrow(sendGroupInviteInputSchema, rawInput);
  const output = await sendGroupInvite(request);

  const { invite, invitePath } = output;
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
    data: resource,
  };
}

export async function regenerateGroupInviteController(
  rawInput: unknown,
): Promise<RegenerateGroupInviteResponse> {
  const request = parseOrThrow(regenerateGroupInviteInputSchema, rawInput);
  const output = await regenerateGroupInvite(request);

  await appendGroupAuditLog({
    groupId: request.groupId,
    eventType: "INVITE_LINK_REGENERATED",
    summary: `Regenerated invite link (v${output.inviteTokenVersion})`,
    metadata: {
      inviteTokenVersion: output.inviteTokenVersion,
    },
  }).catch(() => {});

  const resource: GroupInviteResource = {
    groupId: output.groupId,
    slug: output.slug,
    inviteToken: output.inviteToken,
    inviteTokenVersion: output.inviteTokenVersion,
    invitePath: output.invitePath,
  };

  return {
    data: resource,
  };
}

export async function joinGroupController(
  rawInput: unknown,
): Promise<JoinGroupResponse> {
  const request = parseOrThrow(joinGroupInputSchema, rawInput);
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
    data: {
      groupId: output.groupId,
      slug: output.slug,
      status: output.status,
      joinedSharePercentage: output.joinedSharePercentage,
    },
  };
}

export async function getGroupInvitePreviewController(
  rawInput: unknown,
): Promise<ApiResponse<GroupInvitePreviewResult>> {
  const { slug, token } = parseOrThrow(
    getGroupInvitePreviewInputSchema,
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
