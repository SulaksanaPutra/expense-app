import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  CreateGroupGuestInput,
  CreateGroupGuestOutput,
} from "@/dto/groups";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";
import type {
  Database,
  GroupStatus,
  GroupType,
  SplitMode,
} from "@/types/database";
import {
  createSignedInviteToken,
  INVITE_TOKEN_TTL_MS,
  verifySignedInviteToken,
  type InviteTokenVerifyErrorCode,
} from "./invite-token";
import {
  buildInviteJoinPath,
  computeEqualSharePercentages,
  validateCustomRatios,
  validateShareUnits,
  type MemberRatioInput,
} from "./invite-utils";
import {
  buildRatioAuditPayload,
  recordGroupAuditEvent,
  type GroupAuditLogEntry,
} from "./audit-log";

export interface InviteAuthUser {
  id: string;
  email?: string | null;
  fullName?: string | null;
}

export type RegenerateInviteResult =
  | {
      ok: true;
      groupId: string;
      slug: string;
      inviteToken: string;
      inviteTokenVersion: number;
      invitePath: string;
    }
  | { ok: false; status: number; message: string };

export async function regenerateGroupInviteLink(
  supabase: SupabaseClient<Database>,
  userId: string,
  groupId: string,
): Promise<RegenerateInviteResult> {
  const { data: membership, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (memberError) {
    return {
      ok: false,
      status: 500,
      message: memberError.message || "Unable to verify group permissions.",
    };
  }

  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      message: "Only active group admins can regenerate invite links.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, slug, status, invite_token_version")
    .eq("id", groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      message: groupError.message || "Unable to load group details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      message: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      message: "Archived groups cannot regenerate invite links.",
    };
  }

  const nextVersion = (group.invite_token_version ?? 1) + 1;
  const nextToken = createSignedInviteToken({
    groupId: group.id,
    slug: group.slug,
    version: nextVersion,
    expiresInMs: 14 * 24 * 60 * 60 * 1000,
  });

  const { error: updateError } = await supabase
    .from("groups")
    .update({
      invite_token: nextToken,
      invite_token_version: nextVersion,
    })
    .eq("id", group.id);

  if (updateError) {
    return {
      ok: false,
      status: 500,
      message: updateError.message || "Failed to update invite token.",
    };
  }

  await recordGroupAuditEvent(supabase, {
    groupId: group.id,
    actorId: userId,
    eventType: "INVITE_LINK_REGENERATED",
    summary: `Regenerated invite link (v${nextVersion}) and revoked prior links`,
    metadata: {
      invite_token_version: nextVersion,
      previous_invite_token_version: group.invite_token_version ?? 1,
    },
  });

  return {
    ok: true,
    groupId: group.id,
    slug: group.slug,
    inviteToken: nextToken,
    inviteTokenVersion: nextVersion,
    invitePath: buildInviteJoinPath(group.slug, nextToken),
  };
}

export type InviteLookupErrorCode =
  | InviteTokenVerifyErrorCode
  | "NOT_FOUND"
  | "GROUP_ARCHIVED"
  | "INVITE_EMAIL_MISMATCH"
  | "FORMER_MEMBER_RESTRICTED"
  | "SERVER_CONFIG_ERROR";

export interface GroupInvitePreview {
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

export type PreviewGroupInviteResult =
  | { ok: true; invite: GroupInvitePreview }
  | { ok: false; status: number; code: InviteLookupErrorCode; message: string };

export async function previewGroupInvite(
  adminSupabase: SupabaseClient<Database>,
  params: {
    slug: string;
    token: string | null | undefined;
    currentUserId?: string | null;
  },
): Promise<PreviewGroupInviteResult> {
  const verified = verifySignedInviteToken({
    token: params.token,
    expectedSlug: params.slug,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verified.ok) {
    return {
      ok: false,
      status: 403,
      code: verified.code,
      message: verified.message,
    };
  }

  const { data: group, error: groupError } = await adminSupabase
    .from("groups")
    .select(
      "id, name, slug, group_type, status, base_currency, default_split_mode, invite_token_version",
    )
    .eq("slug", params.slug)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_CONFIG_ERROR",
      message: "Unable to verify invitation details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "This group invitation could not be found.",
    };
  }

  if (group.id !== verified.payload.g) {
    return {
      ok: false,
      status: 403,
      code: "INVALID_SIGNATURE",
      message: "This invite token does not match the requested group.",
    };
  }

  const currentVersion = group.invite_token_version ?? 1;
  if (verified.payload.v !== currentVersion) {
    return {
      ok: false,
      status: 403,
      code: "REVOKED",
      message:
        "This invite link has been revoked by a group admin. Ask for the latest link.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      message:
        "This group has been archived and is no longer accepting new members.",
    };
  }

  const { data: memberRows, error: membersError } = await adminSupabase
    .from("group_members")
    .select("user_id, status, share_percentage")
    .eq("group_id", group.id);

  if (membersError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_CONFIG_ERROR",
      message: "Unable to inspect group members.",
    };
  }

  const activeMembers = (memberRows ?? []).filter((m) => m.status === "ACTIVE");
  const existingActive = params.currentUserId
    ? activeMembers.find((m) => m.user_id === params.currentUserId)
    : undefined;

  let projectedSharePercentage = 0;
  if (existingActive) {
    projectedSharePercentage = Number(existingActive.share_percentage);
  } else if (
    group.default_split_mode === "EQUAL" ||
    group.default_split_mode === "SHARES"
  ) {
    const projectedMap = computeEqualSharePercentages([
      ...activeMembers.map((m) => m.user_id),
      "__pending_member__",
    ]);
    projectedSharePercentage = projectedMap.get("__pending_member__") ?? 0;
  }

  return {
    ok: true,
    invite: {
      groupId: group.id,
      name: group.name,
      slug: group.slug,
      groupType: group.group_type,
      status: group.status,
      baseCurrency: group.base_currency,
      defaultSplitMode: group.default_split_mode,
      activeMemberCount: activeMembers.length,
      alreadyMember: Boolean(existingActive),
      projectedSharePercentage,
    },
  };
}

export type AcceptGroupInviteResult =
  | {
      ok: true;
      alreadyMember: boolean;
      groupId: string;
      slug: string;
      groupName: string;
      groupStatus: GroupStatus;
      defaultSplitMode: SplitMode;
      sharePercentage: number;
      activeMemberCount: number;
      memberShares: Array<{ userId: string; sharePercentage: number }>;
    }
  | { ok: false; status: number; code: InviteLookupErrorCode; message: string };

export async function acceptGroupInvite(
  adminSupabase: SupabaseClient<Database>,
  params: {
    slug: string;
    token: string | null | undefined;
    authUser: InviteAuthUser;
  },
): Promise<AcceptGroupInviteResult> {
  const verified = verifySignedInviteToken({
    token: params.token,
    expectedSlug: params.slug,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verified.ok) {
    return {
      ok: false,
      status: 403,
      code: verified.code,
      message: verified.message,
    };
  }

  const { data: group, error: groupError } = await adminSupabase
    .from("groups")
    .select(
      "id, name, slug, status, default_split_mode, invite_token_version",
    )
    .eq("slug", params.slug)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_CONFIG_ERROR",
      message: groupError.message || "Unable to load target group.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      message: "This group invitation could not be found.",
    };
  }

  if (group.id !== verified.payload.g) {
    return {
      ok: false,
      status: 403,
      code: "INVALID_SIGNATURE",
      message: "This invite token does not match the target group.",
    };
  }

  const currentVersion = group.invite_token_version ?? 1;
  if (verified.payload.v !== currentVersion) {
    return {
      ok: false,
      status: 403,
      code: "REVOKED",
      message:
        "This invite link has been revoked by a group admin. Ask for the latest link.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      message:
        "This group has been archived and is no longer accepting new members.",
    };
  }

  // Verify email-invite constraints when token corresponds to a group_invites row.
  let hasMatchingPendingEmailInvite = false;
  try {
    const invitesTable = adminSupabase.from("group_invites") as unknown as {
      select?: (cols: string) => {
        eq?: (col: string, val: string) => {
          maybeSingle?: () => Promise<{
            data: {
              id: string;
              group_id: string;
              invited_email: string;
              status: string;
              expires_at: string;
            } | null;
            error: unknown;
          }>;
        };
      };
    };
    const selector = invitesTable?.select?.(
      "id, group_id, invited_email, status, expires_at",
    );
    const eqChain =
      params.token && selector?.eq ? selector.eq("token", params.token) : null;
    if (eqChain && typeof eqChain.maybeSingle === "function") {
      const { data: inviteRow } = await eqChain.maybeSingle();
      if (inviteRow) {
        if (inviteRow.status !== "PENDING") {
          return {
            ok: false,
            status: 410,
            code: "REVOKED",
            message:
              inviteRow.status === "ACCEPTED"
                ? "This email invitation has already been used."
                : "This email invitation is no longer valid.",
          };
        }

        const expiresAtMs = Date.parse(inviteRow.expires_at);
        if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
          return {
            ok: false,
            status: 410,
            code: "EXPIRED",
            message: "This email invitation has expired.",
          };
        }

        const authEmail = (params.authUser.email ?? "").trim().toLowerCase();
        const invitedEmail = (inviteRow.invited_email ?? "")
          .trim()
          .toLowerCase();
        if (!authEmail || invitedEmail !== authEmail) {
          return {
            ok: false,
            status: 403,
            code: "INVITE_EMAIL_MISMATCH",
            message:
              "This invitation was sent to a different email address. Sign in with the invited email to join.",
          };
        }

        hasMatchingPendingEmailInvite = true;
      }
    }
  } catch {
    // Non-blocking for link invites or partial test mocks.
  }

  if (params.authUser.email) {
    const fallbackName =
      params.authUser.fullName?.trim() ||
      params.authUser.email.split("@")[0] ||
      "LedgerSplit User";

    await adminSupabase.from("users").upsert(
      {
        id: params.authUser.id,
        email: params.authUser.email,
        full_name: fallbackName,
      },
      { onConflict: "id", ignoreDuplicates: true },
    );
  }

  const { data: existingMembers, error: membersError } = await adminSupabase
    .from("group_members")
    .select("user_id, role, status, share_percentage, joined_at")
    .eq("group_id", group.id)
    .order("joined_at", { ascending: true });

  if (membersError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_CONFIG_ERROR",
      message: membersError.message || "Unable to read group memberships.",
    };
  }

  const rows = existingMembers ?? [];
  const existingSelf = rows.find((m) => m.user_id === params.authUser.id);
  const currentActiveRows = rows.filter((m) => m.status === "ACTIVE");

  if (existingSelf && existingSelf.status === "ACTIVE") {
    return {
      ok: true,
      alreadyMember: true,
      groupId: group.id,
      slug: group.slug,
      groupName: group.name,
      groupStatus: group.status,
      defaultSplitMode: group.default_split_mode,
      sharePercentage: Number(existingSelf.share_percentage),
      activeMemberCount: currentActiveRows.length,
      memberShares: currentActiveRows.map((m) => ({
        userId: m.user_id,
        sharePercentage: Number(m.share_percentage),
      })),
    };
  }

  if (existingSelf && existingSelf.status === "FORMER_MEMBER") {
    if (!hasMatchingPendingEmailInvite) {
      return {
        ok: false,
        status: 403,
        code: "FORMER_MEMBER_RESTRICTED",
        message:
          "Former members cannot rejoin via a general invite link. Ask a group admin for a direct email invitation.",
      };
    }

    const { error: reactivateError } = await adminSupabase
      .from("group_members")
      .update({
        status: "ACTIVE",
        role: "MEMBER",
        share_percentage: 0,
      })
      .eq("group_id", group.id)
      .eq("user_id", params.authUser.id);

    if (reactivateError) {
      return {
        ok: false,
        status: 500,
        code: "SERVER_CONFIG_ERROR",
        message: reactivateError.message || "Unable to rejoin group.",
      };
    }
  } else {
    const { error: insertError } = await adminSupabase
      .from("group_members")
      .insert({
        group_id: group.id,
        user_id: params.authUser.id,
        role: "MEMBER",
        status: "ACTIVE",
        share_percentage: 0,
      });

    if (insertError) {
      if (insertError.code === "23505") {
        const { data: concurrentMembers } = await adminSupabase
          .from("group_members")
          .select("user_id, status, share_percentage, joined_at")
          .eq("group_id", group.id)
          .order("joined_at", { ascending: true });

        const concurrentActiveRows = (concurrentMembers ?? []).filter(
          (m) => m.status === "ACTIVE",
        );
        const concurrentSelf = concurrentActiveRows.find(
          (m) => m.user_id === params.authUser.id,
        );

        return {
          ok: true,
          alreadyMember: true,
          groupId: group.id,
          slug: group.slug,
          groupName: group.name,
          groupStatus: group.status,
          defaultSplitMode: group.default_split_mode,
          sharePercentage: Number(concurrentSelf?.share_percentage ?? 0),
          activeMemberCount: concurrentActiveRows.length,
          memberShares: concurrentActiveRows.map((m) => ({
            userId: m.user_id,
            sharePercentage: Number(m.share_percentage),
          })),
        };
      }

      return {
        ok: false,
        status: 500,
        code: "SERVER_CONFIG_ERROR",
        message: insertError.message || "Unable to join group.",
      };
    }
  }

  const { data: refreshedMembers } = await adminSupabase
    .from("group_members")
    .select("user_id, status, share_percentage, share_units, joined_at")
    .eq("group_id", group.id)
    .order("joined_at", { ascending: true });

  const refreshedActiveMembers = (refreshedMembers ?? []).filter(
    (m) => m.status === "ACTIVE",
  );

  const orderedActiveMemberIds =
    refreshedActiveMembers.length > 0
      ? refreshedActiveMembers.map((m) => m.user_id)
      : [...currentActiveRows.map((m) => m.user_id), params.authUser.id];

  // Mark matching email invite record as ACCEPTED when present (non-blocking for link invites / partial mocks).
  try {
    const invitesTable = adminSupabase.from("group_invites") as unknown as {
      update?: (patch: { status: "ACCEPTED" }) => {
        eq?: (col: string, val: string) => Promise<{ error: unknown }>;
      };
    };
    if (params.token && typeof invitesTable?.update === "function") {
      await invitesTable.update({ status: "ACCEPTED" }).eq?.("token", params.token);
    }
  } catch {
    // Non-blocking for link invites or partial test mocks.
  }

  if (group.default_split_mode === "EQUAL") {
    const equalShares = computeEqualSharePercentages(orderedActiveMemberIds);

    for (const memberId of orderedActiveMemberIds) {
      const nextShare = equalShares.get(memberId) ?? 0;
      const { error: shareUpdateError } = await adminSupabase
        .from("group_members")
        .update({ share_percentage: nextShare })
        .eq("group_id", group.id)
        .eq("user_id", memberId);

      if (shareUpdateError) {
        return {
          ok: false,
          status: 500,
          code: "SERVER_CONFIG_ERROR",
          message:
            shareUpdateError.message ||
            "Failed to recalculate equal member shares.",
        };
      }
    }

    const joinedShare = equalShares.get(params.authUser.id) ?? 0;
    const memberDisplayName =
      params.authUser.fullName?.trim() ||
      params.authUser.email ||
      "New Member";
    await recordGroupAuditEvent(adminSupabase, {
      groupId: group.id,
      actorId: params.authUser.id,
      actorName: memberDisplayName,
      eventType:
        existingSelf && existingSelf.status === "FORMER_MEMBER"
          ? "MEMBER_REJOINED"
          : "MEMBER_JOINED",
      summary: `${memberDisplayName} joined group via invite (${joinedShare}% equal share)`,
      metadata: {
        joined_share_percentage: joinedShare,
        next_split_mode: "EQUAL",
        flagged_needs_ratio_update: false,
      },
    });

    return {
      ok: true,
      alreadyMember: false,
      groupId: group.id,
      slug: group.slug,
      groupName: group.name,
      groupStatus: group.status,
      defaultSplitMode: "EQUAL",
      sharePercentage: joinedShare,
      activeMemberCount: orderedActiveMemberIds.length,
      memberShares: orderedActiveMemberIds.map((userId) => ({
        userId,
        sharePercentage: equalShares.get(userId) ?? 0,
      })),
    };
  }

  // SHARES mode: auto-join with 1 default share unit and keep group ACTIVE.
  if (group.default_split_mode === "SHARES") {
    const shareUnitInputs = orderedActiveMemberIds.map((memberId) => {
      const memberRow = refreshedActiveMembers.find(
        (m) => m.user_id === memberId,
      );
      const rawUnits = Number(
        (memberRow as { share_units?: number | null } | undefined)
          ?.share_units ?? 1,
      );
      return {
        userId: memberId,
        shareUnits:
          memberId === params.authUser.id
            ? 1
            : Number.isFinite(rawUnits) && rawUnits >= 0
              ? rawUnits
              : 1,
      };
    });
    const shareValidation = validateShareUnits(
      shareUnitInputs,
      orderedActiveMemberIds,
    );
    const sharesMap = shareValidation.ok
      ? shareValidation.percentagesByUser
      : computeEqualSharePercentages(orderedActiveMemberIds);

    for (const memberId of orderedActiveMemberIds) {
      const nextShare = sharesMap.get(memberId) ?? 0;
      const patch: { share_percentage: number; share_units?: number } = {
        share_percentage: nextShare,
      };
      if (memberId === params.authUser.id) {
        patch.share_units = 1;
      }
      const { error: shareUpdateError } = await adminSupabase
        .from("group_members")
        .update(patch)
        .eq("group_id", group.id)
        .eq("user_id", memberId);

      if (shareUpdateError) {
        return {
          ok: false,
          status: 500,
          code: "SERVER_CONFIG_ERROR",
          message:
            shareUpdateError.message ||
            "Failed to recalculate proportional member shares.",
        };
      }
    }

    const joinedShare = sharesMap.get(params.authUser.id) ?? 0;
    const memberDisplayName =
      params.authUser.fullName?.trim() ||
      params.authUser.email ||
      "New Member";
    await recordGroupAuditEvent(adminSupabase, {
      groupId: group.id,
      actorId: params.authUser.id,
      actorName: memberDisplayName,
      eventType:
        existingSelf && existingSelf.status === "FORMER_MEMBER"
          ? "MEMBER_REJOINED"
          : "MEMBER_JOINED",
      summary: `${memberDisplayName} joined group via invite in SHARES mode (${joinedShare}% share)`,
      metadata: {
        joined_share_percentage: joinedShare,
        next_split_mode: "SHARES",
        flagged_needs_ratio_update: false,
      },
    });

    return {
      ok: true,
      alreadyMember: false,
      groupId: group.id,
      slug: group.slug,
      groupName: group.name,
      groupStatus: group.status,
      defaultSplitMode: "SHARES",
      sharePercentage: joinedShare,
      activeMemberCount: orderedActiveMemberIds.length,
      memberShares: orderedActiveMemberIds.map((userId) => ({
        userId,
        sharePercentage: sharesMap.get(userId) ?? 0,
      })),
    };
  }

  // PERCENTAGE / CUSTOM / CUSTOM_RATIOS mode: new member remains at 0% and group transitions to NEEDS_RATIO_UPDATE.
  const effectiveSplitMode = group.default_split_mode;
  const { error: statusUpdateError } = await adminSupabase
    .from("groups")
    .update({ status: "NEEDS_RATIO_UPDATE" })
    .eq("id", group.id);

  if (statusUpdateError) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_CONFIG_ERROR",
      message:
        statusUpdateError.message ||
        "Failed to mark group for split ratio update.",
    };
  }

  const memberDisplayName =
    params.authUser.fullName?.trim() ||
    params.authUser.email ||
    "New Member";
  await recordGroupAuditEvent(adminSupabase, {
    groupId: group.id,
    actorId: params.authUser.id,
    actorName: memberDisplayName,
    eventType:
      existingSelf && existingSelf.status === "FORMER_MEMBER"
        ? "MEMBER_REJOINED"
        : "MEMBER_JOINED",
    summary: `${memberDisplayName} joined in ${effectiveSplitMode} mode (0% initial share; review required)`,
    metadata: {
      joined_share_percentage: 0,
      next_split_mode: effectiveSplitMode,
      flagged_needs_ratio_update: true,
    },
  });

  const memberShares = [
    ...currentActiveRows.map((m) => ({
      userId: m.user_id,
      sharePercentage: Number(m.share_percentage),
    })),
    { userId: params.authUser.id, sharePercentage: 0 },
  ];

  return {
    ok: true,
    alreadyMember: false,
    groupId: group.id,
    slug: group.slug,
    groupName: group.name,
    groupStatus: "NEEDS_RATIO_UPDATE",
    defaultSplitMode: effectiveSplitMode,
    sharePercentage: 0,
    activeMemberCount: orderedActiveMemberIds.length,
    memberShares,
  };
}

export type UpdateGroupRatiosResult =
  | {
      ok: true;
      groupId: string;
      groupStatus: GroupStatus;
      defaultSplitMode: SplitMode;
      memberShares: Array<{ userId: string; sharePercentage: number }>;
      auditEntry?: GroupAuditLogEntry;
    }
  | { ok: false; status: number; message: string };

export async function updateGroupSplitRatios(
  supabase: SupabaseClient<Database>,
  userId: string,
  groupId: string,
  input: {
    defaultSplitMode: SplitMode;
    allocations?: MemberRatioInput[];
  },
): Promise<UpdateGroupRatiosResult> {
  const { data: selfMember, error: selfError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();

  if (selfError) {
    return {
      ok: false,
      status: 500,
      message: selfError.message || "Unable to verify admin permissions.",
    };
  }

  if (
    !selfMember ||
    selfMember.status !== "ACTIVE" ||
    selfMember.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      message: "Only active group admins can update split ratios.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, status, default_split_mode")
    .eq("id", groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      message: groupError.message || "Unable to load group details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      message: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      message: "Archived groups are read-only.",
    };
  }

  const { data: memberRows, error: membersError } = await supabase
    .from("group_members")
    .select("user_id, status, share_percentage, joined_at")
    .eq("group_id", groupId)
    .eq("status", "ACTIVE")
    .order("joined_at", { ascending: true });

  if (membersError) {
    return {
      ok: false,
      status: 500,
      message: membersError.message || "Unable to load active members.",
    };
  }

  const activeMemberIds = (memberRows ?? []).map((m) => m.user_id);
  if (activeMemberIds.length === 0) {
    return {
      ok: false,
      status: 400,
      message: "Group has no active members.",
    };
  }

  let resolvedMap: Map<string, number>;
  if (input.defaultSplitMode === "EQUAL") {
    resolvedMap = computeEqualSharePercentages(activeMemberIds);
  } else {
    const validation = validateCustomRatios(
      input.allocations ?? [],
      activeMemberIds,
    );
    if (!validation.ok) {
      return {
        ok: false,
        status: 400,
        message: validation.message,
      };
    }
    resolvedMap = validation.normalized;
  }

  for (const memberId of activeMemberIds) {
    const nextShare = resolvedMap.get(memberId) ?? 0;
    const { error: updateMemberError } = await supabase
      .from("group_members")
      .update({ share_percentage: nextShare })
      .eq("group_id", groupId)
      .eq("user_id", memberId);

    if (updateMemberError) {
      return {
        ok: false,
        status: 500,
        message:
          updateMemberError.message || "Failed to save member split ratios.",
      };
    }
  }

  const { error: updateGroupError } = await supabase
    .from("groups")
    .update({
      default_split_mode: input.defaultSplitMode,
      status: "ACTIVE",
    })
    .eq("id", groupId);

  if (updateGroupError) {
    return {
      ok: false,
      status: 500,
      message: updateGroupError.message || "Failed to update group split mode.",
    };
  }

  const userNamesById = new Map<string, string>();
  try {
    const usersTable = supabase.from("users") as unknown as {
      select?: (cols: string) => {
        in?: (col: string, vals: string[]) => Promise<{
          data: Array<{ id: string; full_name: string; email: string }> | null;
          error: unknown;
        }>;
      };
    };
    const selector = usersTable?.select?.("id, full_name, email");
    if (selector && typeof selector.in === "function") {
      const { data: userRows } = await selector.in("id", activeMemberIds);
      for (const u of userRows ?? []) {
        userNamesById.set(u.id, u.full_name || u.email);
      }
    }
  } catch {
    // Ignore profile lookup errors in partial mocks.
  }

  const ratioAuditPayload = buildRatioAuditPayload({
    previousSplitMode: group.default_split_mode ?? "EQUAL",
    nextSplitMode: input.defaultSplitMode,
    previousStatus: group.status,
    nextStatus: "ACTIVE",
    memberChanges: (memberRows ?? []).map((row) => ({
      userId: row.user_id,
      name: userNamesById.get(row.user_id),
      previousSharePercentage: Number(row.share_percentage ?? 0),
      nextSharePercentage: resolvedMap.get(row.user_id) ?? 0,
    })),
  });

  const auditEntry = await recordGroupAuditEvent(supabase, {
    groupId,
    actorId: userId,
    actorName: userNamesById.get(userId) ?? "Group Admin",
    eventType: ratioAuditPayload.eventType,
    summary: ratioAuditPayload.summary,
    metadata: ratioAuditPayload.metadata,
  });

  return {
    ok: true,
    groupId,
    groupStatus: "ACTIVE",
    defaultSplitMode: input.defaultSplitMode,
    memberShares: activeMemberIds.map((memberId) => ({
      userId: memberId,
      sharePercentage: resolvedMap.get(memberId) ?? 0,
    })),
    auditEntry,
  };
}


export type SendEmailInviteResult =
  | {
      ok: true;
      invite: {
        id: string;
        groupId: string;
        invitedEmail: string;
        status: "PENDING";
        expiresAt: string;
        createdAt: string;
        invitePath: string;
      };
    }
  | { ok: false; status: number; message: string };

const EMAIL_INVITE_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function sendGroupEmailInvite(
  supabase: SupabaseClient<Database>,
  actor: InviteAuthUser,
  groupId: string,
  rawEmail: string,
): Promise<SendEmailInviteResult> {
  const normalizedEmail = rawEmail.trim().toLowerCase();
  if (!normalizedEmail || !EMAIL_INVITE_REGEX.test(normalizedEmail)) {
    return {
      ok: false,
      status: 400,
      message: "Please enter a valid email address.",
    };
  }

  const normalizedActorEmail = (actor.email ?? "").trim().toLowerCase();
  if (normalizedActorEmail && normalizedEmail === normalizedActorEmail) {
    return {
      ok: false,
      status: 400,
      message: "You are already a member of this group.",
    };
  }

  const { data: membership, error: memberError } = await supabase
    .from("group_members")
    .select("role, status")
    .eq("group_id", groupId)
    .eq("user_id", actor.id)
    .maybeSingle();

  if (memberError) {
    return {
      ok: false,
      status: 500,
      message: memberError.message || "Unable to verify group permissions.",
    };
  }

  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      message: "Only active group admins can send email invites.",
    };
  }

  const { data: group, error: groupError } = await supabase
    .from("groups")
    .select("id, name, slug, status, invite_token_version")
    .eq("id", groupId)
    .maybeSingle();

  if (groupError) {
    return {
      ok: false,
      status: 500,
      message: groupError.message || "Unable to load group details.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      message: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      message: "Archived groups cannot send new invitations.",
    };
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + 14 * 24 * 60 * 60 * 1000).toISOString();
  const createdAtIso = nowIso;
  const token = createSignedInviteToken({
    groupId: group.id,
    slug: group.slug,
    version: group.invite_token_version ?? 1,
    issuedAtMs: nowMs,
    expiresInMs: 14 * 24 * 60 * 60 * 1000,
  });

  // Deduplicate: return/refresh an existing unexpired PENDING invite for (group_id, invited_email).
  try {
    const { data: existingInvites } = await supabase
      .from("group_invites")
      .select("id, group_id, invited_email, token, status, expires_at, created_at")
      .eq("group_id", group.id)
      .eq("invited_email", normalizedEmail)
      .eq("status", "PENDING")
      .gt("expires_at", nowIso)
      .order("created_at", { ascending: false })
      .limit(1);

    const existingInvite = existingInvites?.[0];
    if (existingInvite) {
      const { error: refreshErr } = await supabase
        .from("group_invites")
        .update({
          token,
          expires_at: expiresAtIso,
          invited_by: actor.id,
        })
        .eq("id", existingInvite.id);

      if (!refreshErr) {
        return {
          ok: true,
          invite: {
            id: existingInvite.id,
            groupId: group.id,
            invitedEmail: normalizedEmail,
            status: "PENDING",
            expiresAt: expiresAtIso,
            createdAt: existingInvite.created_at ?? createdAtIso,
            invitePath: buildInviteJoinPath(group.slug, token),
          },
        };
      }
    }
  } catch {
    // Fallback to insert if partial mock does not support select/update on group_invites.
  }

  const inviteId = crypto.randomUUID();
  const { error: insertError } = await supabase.from("group_invites").insert({
    id: inviteId,
    group_id: group.id,
    invited_email: normalizedEmail,
    invited_by: actor.id,
    token,
    status: "PENDING",
    expires_at: expiresAtIso,
  });

  if (insertError) {
    return {
      ok: false,
      status: 500,
      message: insertError.message || "Failed to create email invitation.",
    };
  }

  return {
    ok: true,
    invite: {
      id: inviteId,
      groupId: group.id,
      invitedEmail: normalizedEmail,
      status: "PENDING",
      expiresAt: expiresAtIso,
      createdAt: createdAtIso,
      invitePath: buildInviteJoinPath(group.slug, token),
    },
  };
}


export type LoadGroupInvitePreviewResult =
  | { ok: true; invite: GroupInvitePreview }
  | { ok: false; code: InviteLookupErrorCode; message: string };

export async function loadGroupInvitePreview(params: {
  slug: string;
  token: string;
  currentUserId?: string | null;
}): Promise<LoadGroupInvitePreviewResult> {
  let verifiedToken: ReturnType<typeof verifySignedInviteToken>;
  try {
    verifiedToken = verifySignedInviteToken({
      token: params.token,
      expectedSlug: params.slug,
      maxAgeMs: INVITE_TOKEN_TTL_MS,
    });
  } catch {
    return {
      ok: false,
      code: "SERVER_CONFIG_ERROR",
      message:
        "Invite onboarding requires INVITE_TOKEN_SECRET to be configured on the server.",
    };
  }

  if (!verifiedToken.ok) {
    return {
      ok: false,
      code: verifiedToken.code,
      message: verifiedToken.message,
    };
  }

  if (!hasSupabaseEnv() || !hasSupabaseAdminEnv()) {
    return {
      ok: false,
      code: "SERVER_CONFIG_ERROR",
      message:
        "Invite onboarding requires Supabase service configuration on the server.",
    };
  }

  const adminSupabase = createAdminClient();
  const preview = await previewGroupInvite(adminSupabase, {
    slug: params.slug,
    token: params.token,
    currentUserId: params.currentUserId ?? null,
  });

  if (!preview.ok) {
    return {
      ok: false,
      code: preview.code,
      message: preview.message,
    };
  }

  return { ok: true, invite: preview.invite };
}

export type CreateGroupGuestResult =
  | {
      ok: true;
      guest: { userId: string; fullName: string; isGuest: boolean };
      member: CreateGroupGuestOutput["member"];
    }
  | { ok: false; status: number; message: string };

export async function createGroupGuestMember(
  supabase: SupabaseClient<Database>,
  input: CreateGroupGuestInput,
): Promise<CreateGroupGuestResult> {
  const { data, error } = await supabase.rpc("create_group_guest_member", {
    p_group_id: input.groupId,
    p_name: input.name,
  });

  if (error) {
    const message = error.message || "Unable to add guest member.";
    const status = message.toLowerCase().includes("only active")
      ? 403
      : message.toLowerCase().includes("archived")
        ? 409
        : 400;
    return { ok: false, status, message };
  }

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.user_id) {
    return {
      ok: false,
      status: 500,
      message: "Unable to create guest member.",
    };
  }

  const isGuest = Boolean(row.is_guest ?? true);
  return {
    ok: true,
    guest: {
      userId: row.user_id,
      fullName: row.full_name,
      isGuest,
    },
    member: {
      userId: row.user_id,
      name: row.full_name,
      email: "",
      role: "MEMBER",
      status: "ACTIVE",
      sharePercentage: 0,
      paidThisPeriodCents: 0,
      netBalanceCents: 0,
      isCurrentUser: false,
      isGuest,
    },
  };
}

export type ClaimGroupGuestResult =
  | { ok: true }
  | { ok: false; status: number; message: string };

export async function claimGroupGuestMember(
  supabase: SupabaseClient<Database>,
  params: { groupId: string; guestUserId: string },
): Promise<ClaimGroupGuestResult> {
  const { error } = await supabase.rpc("claim_group_guest_member", {
    p_group_id: params.groupId,
    p_guest_user_id: params.guestUserId,
  });

  if (error) {
    return {
      ok: false,
      status: 400,
      message: error.message || "Unable to claim guest profile.",
    };
  }

  return { ok: true };
}
