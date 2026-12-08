import { createHmac, timingSafeEqual } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionResult } from "@/dto/common";
import type {
  JoinGroupOutput,
  JoinGroupRequest,
  RegenerateGroupInviteOutput,
  RegenerateGroupInviteRequest,
  SendGroupInviteOutput,
  SendGroupInviteRequest,
} from "@/dto/group-invites";
import {
  getAuthenticatedMemberships,
  getAuthenticatedProfile,
  getAuthenticatedUserId,
  getRequestSupabaseClient,
} from "@/services/session.service";
import type { GroupMember, User } from "@/types";
import type { Database } from "@/types/database";

export const INVITE_TOKEN_TTL_DAYS = 14;
export const INVITE_TOKEN_TTL_MS = INVITE_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

export interface SignedInvitePayload {
  g: string;
  s: string;
  v: number;
  iat: number;
  exp?: number;
}

export type InviteTokenVerifyErrorCode =
  | "MISSING_TOKEN"
  | "MALFORMED_TOKEN"
  | "INVALID_SIGNATURE"
  | "MISMATCHED_SLUG"
  | "EXPIRED"
  | "REVOKED";

export type VerifySignedInviteResult =
  | { ok: true; payload: SignedInvitePayload }
  | { ok: false; code: InviteTokenVerifyErrorCode; message: string };

const DEV_FALLBACK_SECRET = "ledgersplit-dev-invite-signing-secret-v1";
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthContext {
  supabase: SupabaseClient<Database>;
  userId: string;
  memberships: GroupMember[];
  profile: User | null;
}

async function resolveAuthContext(): Promise<
  { ok: true; ctx: AuthContext } | { ok: false; failure: ActionResult<never> }
> {
  const [supabase, userId, memberships, profile] = await Promise.all([
    getRequestSupabaseClient(),
    getAuthenticatedUserId(),
    getAuthenticatedMemberships(),
    getAuthenticatedProfile(),
  ]);

  if (!supabase) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 503,
        code: "SUPABASE_NOT_CONFIGURED",
        error: "Supabase environment is not configured.",
      },
    };
  }

  if (!userId) {
    return {
      ok: false,
      failure: {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Authentication required.",
      },
    };
  }

  return { ok: true, ctx: { supabase, userId, memberships, profile } };
}

export function getInviteSigningSecret(explicitSecret?: string): string {
  if (explicitSecret) {
    return explicitSecret;
  }

  const serverSecret = process.env.INVITE_TOKEN_SECRET?.trim();
  if (serverSecret) {
    return serverSecret;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error("INVITE_TOKEN_SECRET must be configured in production.");
  }

  return DEV_FALLBACK_SECRET;
}

function signPayloadEncoded(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret)
    .update(payloadB64)
    .digest("base64url");
}

function buildInvitePath(slug: string, token: string): string {
  return `/join/${encodeURIComponent(slug)}?token=${encodeURIComponent(token)}`;
}

export function createSignedInviteToken(params: {
  groupId: string;
  slug: string;
  version: number;
  issuedAtMs?: number;
  expiresInMs?: number;
  secret?: string;
}): string {
  const version = Math.trunc(params.version);
  if (
    !params.groupId ||
    !params.slug ||
    !Number.isInteger(version) ||
    version < 1
  ) {
    throw new Error("Invalid invite token parameters.");
  }

  const issuedAtMs = params.issuedAtMs ?? Date.now();
  const payload: SignedInvitePayload = {
    g: params.groupId,
    s: params.slug,
    v: version,
    iat: issuedAtMs,
  };

  if (
    typeof params.expiresInMs === "number" &&
    Number.isFinite(params.expiresInMs) &&
    params.expiresInMs > 0
  ) {
    payload.exp = issuedAtMs + Math.trunc(params.expiresInMs);
  }

  const payloadB64 = Buffer.from(JSON.stringify(payload), "utf8").toString(
    "base64url",
  );
  const signatureB64 = signPayloadEncoded(
    payloadB64,
    getInviteSigningSecret(params.secret),
  );

  return `${payloadB64}.${signatureB64}`;
}

export function verifySignedInviteToken(params: {
  token: string | null | undefined;
  expectedSlug: string;
  currentVersion?: number;
  nowMs?: number;
  maxAgeMs?: number;
  secret?: string;
}): VerifySignedInviteResult {
  const rawToken = typeof params.token === "string" ? params.token.trim() : "";
  if (!rawToken) {
    return {
      ok: false,
      code: "MISSING_TOKEN",
      message: "Invite token is missing from the link.",
    };
  }

  const dotIndex = rawToken.indexOf(".");
  if (
    dotIndex <= 0 ||
    dotIndex !== rawToken.lastIndexOf(".") ||
    dotIndex === rawToken.length - 1
  ) {
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite link is malformed or incomplete.",
    };
  }

  const payloadB64 = rawToken.slice(0, dotIndex);
  const providedSigB64 = rawToken.slice(dotIndex + 1);

  const expectedSigB64 = signPayloadEncoded(
    payloadB64,
    getInviteSigningSecret(params.secret),
  );

  const providedBuf = Buffer.from(providedSigB64, "utf8");
  const expectedBuf = Buffer.from(expectedSigB64, "utf8");

  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return {
      ok: false,
      code: "INVALID_SIGNATURE",
      message: "This invite link has an invalid signature or was tampered with.",
    };
  }

  let parsed: unknown;
  try {
    const decoded = Buffer.from(payloadB64, "base64url").toString("utf8");
    parsed = JSON.parse(decoded);
  } catch {
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite token could not be decoded.",
    };
  }

  if (!parsed || typeof parsed !== "object") {
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite token payload is invalid.",
    };
  }

  const candidate = parsed as Partial<SignedInvitePayload>;
  if (
    typeof candidate.g !== "string" ||
    !candidate.g ||
    typeof candidate.s !== "string" ||
    !candidate.s ||
    typeof candidate.v !== "number" ||
    !Number.isInteger(candidate.v) ||
    candidate.v < 1 ||
    typeof candidate.iat !== "number" ||
    !Number.isFinite(candidate.iat)
  ) {
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite token is missing required group claims.",
    };
  }

  if (candidate.s !== params.expectedSlug) {
    return {
      ok: false,
      code: "MISMATCHED_SLUG",
      message: "This invite token does not match the requested group.",
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  if (typeof candidate.exp === "number" && nowMs > candidate.exp) {
    return {
      ok: false,
      code: "EXPIRED",
      message: "This invite link has expired. Ask a group admin for a new link.",
    };
  }

  if (
    typeof candidate.exp !== "number" &&
    typeof params.maxAgeMs === "number" &&
    Number.isFinite(params.maxAgeMs) &&
    params.maxAgeMs > 0 &&
    nowMs - candidate.iat > params.maxAgeMs
  ) {
    return {
      ok: false,
      code: "EXPIRED",
      message:
        "This 14-day invite link has expired. Ask a group admin for a new link.",
    };
  }

  if (
    typeof params.currentVersion === "number" &&
    candidate.v !== params.currentVersion
  ) {
    return {
      ok: false,
      code: "REVOKED",
      message:
        "This invite link has been revoked by a group admin. Ask for the latest link.",
    };
  }

  return {
    ok: true,
    payload: {
      g: candidate.g,
      s: candidate.s,
      v: candidate.v,
      iat: candidate.iat,
      ...(typeof candidate.exp === "number" ? { exp: candidate.exp } : {}),
    },
  };
}

export async function sendGroupInvite(
  request: SendGroupInviteRequest,
): Promise<ActionResult<SendGroupInviteOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, userId, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can send group invites.",
    };
  }

  const email = request.email?.trim().toLowerCase() ?? "";
  if (!EMAIL_REGEX.test(email)) {
    return {
      ok: false,
      status: 400,
      code: "VALIDATION_ERROR",
      error: "Please provide a valid email address.",
    };
  }

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, slug, status, invite_token_version")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupErr.message || "Unable to load group.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only and cannot send invites.",
    };
  }

  const nowMs = Date.now();
  const token = createSignedInviteToken({
    groupId: group.id,
    slug: group.slug,
    version: group.invite_token_version ?? 1,
    issuedAtMs: nowMs,
    expiresInMs: INVITE_TOKEN_TTL_MS,
  });

  const expiresAt = new Date(nowMs + INVITE_TOKEN_TTL_MS).toISOString();

  const { data: invite, error: insertErr } = await supabase
    .from("group_invites")
    .insert({
      group_id: group.id,
      invited_email: email,
      invited_by: userId,
      token,
      status: "PENDING",
      expires_at: expiresAt,
    })
    .select("*")
    .single();

  if (insertErr || !invite) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: insertErr?.message || "Unable to create group invite.",
    };
  }

  return {
    ok: true,
    data: {
      invite,
      invitePath: buildInvitePath(group.slug, token),
    },
  };
}

export async function regenerateGroupInvite(
  request: RegenerateGroupInviteRequest,
): Promise<ActionResult<RegenerateGroupInviteOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === request.groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can regenerate invite links.",
    };
  }

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, slug, status, invite_token_version")
    .eq("id", request.groupId)
    .maybeSingle();

  if (groupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupErr.message || "Unable to load group.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "Archived groups are read-only.",
    };
  }

  const nextVersion = (group.invite_token_version ?? 1) + 1;
  const inviteToken = createSignedInviteToken({
    groupId: group.id,
    slug: group.slug,
    version: nextVersion,
    expiresInMs: INVITE_TOKEN_TTL_MS,
  });

  const { error: revokeErr } = await supabase
    .from("group_invites")
    .update({ status: "REVOKED" })
    .eq("group_id", group.id)
    .eq("status", "PENDING");

  if (revokeErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: revokeErr.message || "Unable to revoke previous pending invites.",
    };
  }

  return {
    ok: true,
    data: {
      groupId: group.id,
      slug: group.slug,
      inviteToken,
      inviteTokenVersion: nextVersion,
      invitePath: buildInvitePath(group.slug, inviteToken),
    },
  };
}

export async function revokeGroupInvite(
  groupId: string,
  inviteId: string,
): Promise<ActionResult<{ inviteId: string; status: "REVOKED" }>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships } = auth.ctx;
  const membership = memberships.find((m) => m.group_id === groupId);
  if (
    !membership ||
    membership.status !== "ACTIVE" ||
    membership.role !== "ADMIN"
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      error: "Only active group admins can revoke invites.",
    };
  }

  const { data: revoked, error } = await supabase
    .from("group_invites")
    .update({ status: "REVOKED" })
    .eq("id", inviteId)
    .eq("group_id", groupId)
    .eq("status", "PENDING")
    .select("id")
    .maybeSingle();

  if (error) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: error.message || "Unable to revoke group invite.",
    };
  }

  if (!revoked) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Pending invite not found.",
    };
  }

  return {
    ok: true,
    data: {
      inviteId,
      status: "REVOKED",
    },
  };
}

export async function joinGroup(
  request: JoinGroupRequest,
): Promise<ActionResult<JoinGroupOutput>> {
  const auth = await resolveAuthContext();
  if (!auth.ok) return auth.failure;

  const { supabase, memberships, profile } = auth.ctx;

  const { data: group, error: groupErr } = await supabase
    .from("groups")
    .select("id, slug, status, invite_token_version")
    .eq("slug", request.slug)
    .maybeSingle();

  if (groupErr) {
    return {
      ok: false,
      status: 500,
      code: "SERVER_ERROR",
      error: groupErr.message || "Unable to load group.",
    };
  }

  if (!group) {
    return {
      ok: false,
      status: 404,
      code: "NOT_FOUND",
      error: "Split group not found.",
    };
  }

  if (group.status === "ARCHIVED") {
    return {
      ok: false,
      status: 409,
      code: "GROUP_ARCHIVED",
      error: "This group is archived and cannot accept new members.",
    };
  }

  const verification = verifySignedInviteToken({
    token: request.token,
    expectedSlug: group.slug,
    currentVersion: group.invite_token_version,
    maxAgeMs: INVITE_TOKEN_TTL_MS,
  });

  if (!verification.ok) {
    const status =
      verification.code === "EXPIRED" || verification.code === "REVOKED"
        ? 410
        : 400;
    return {
      ok: false,
      status,
      code: verification.code,
      error: verification.message,
    };
  }

  const existingMember = memberships.find((m) => m.group_id === group.id);
  if (existingMember) {
    return {
      ok: true,
      data: {
        groupId: group.id,
        slug: group.slug,
        status: group.status,
        joinedSharePercentage: existingMember.share_percentage,
      },
    };
  }

  if (profile?.email) {
    await supabase
      .from("group_invites")
      .update({ status: "ACCEPTED" })
      .eq("group_id", group.id)
      .eq("invited_email", profile.email.toLowerCase())
      .eq("status", "PENDING");
  }

  return {
    ok: true,
    data: {
      groupId: group.id,
      slug: group.slug,
      status: group.status,
      joinedSharePercentage: 0,
    },
  };
}
