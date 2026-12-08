import { createHmac, timingSafeEqual } from "node:crypto";
import type { PaginationRequest } from "@/dto/common";
import { ServiceNotConfiguredError, ValidationDomainError } from "@/lib/errors";
import { getPaginationRange } from "@/lib/pagination";
import { sessionService } from "@/services/session.service";
import {
  GROUP_INVITE_STATUS,
  type GroupInvite,
  type GroupInviteInsert,
} from "@/types";

const INVITE_TOKEN_TTL_DAYS = 14;

const DEV_FALLBACK_SECRET = "ledgersplit-dev-invite-signing-secret-v1";

function getInviteSigningSecret(explicitSecret?: string): string {
  if (explicitSecret) {
    return explicitSecret;
  }

  const serverSecret = process.env.INVITE_TOKEN_SECRET?.trim();
  if (serverSecret) {
    return serverSecret;
  }

  if (process.env.NODE_ENV === "production") {
    throw new ServiceNotConfiguredError({ code: "INVITE_TOKEN_SECRET_MISSING" });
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

function createSignedInviteToken(params: {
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
    throw new ValidationDomainError({ code: "INVALID_INVITE_TOKEN_PARAMS" });
  }

  const issuedAtMs = params.issuedAtMs ?? Date.now();
  const payload: {
    g: string;
    s: string;
    v: number;
    iat: number;
    exp?: number;
  } = {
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

function verifySignedInviteToken(params: {
  token: string | null | undefined;
  expectedSlug: string;
  currentVersion?: number;
  nowMs?: number;
  maxAgeMs?: number;
  secret?: string;
}):
  | {
      ok: true;
      payload: {
        g: string;
        s: string;
        v: number;
        iat: number;
        exp?: number;
      };
    }
  | {
      ok: false;
      code:
        | "MISSING_TOKEN"
        | "MALFORMED_TOKEN"
        | "INVALID_SIGNATURE"
        | "MISMATCHED_SLUG"
        | "EXPIRED"
        | "REVOKED";
      message: string;
    } {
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

  const candidate = parsed as Partial<{
    g: string;
    s: string;
    v: number;
    iat: number;
    exp?: number;
  }>;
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

async function listByGroup(
  groupId: string,
  request: PaginationRequest = {},
): Promise<{ invites: GroupInvite[]; totalCount: number }> {
  const supabase = await sessionService.getClient();
  const { from, to } = getPaginationRange(request);

  const { data, count } = await supabase
    .from("group_invites")
    .select("*", { count: "exact" })
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .range(from, to);

  return {
    invites: data,
    totalCount: count ?? data.length,
  };
}

async function getById(inviteId: string, groupId?: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  let query = supabase.from("group_invites").select("*").eq("id", inviteId);
  if (groupId) {
    query = query.eq("group_id", groupId);
  }
  return query.single();
}

async function getByToken(token: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase.from("group_invites").select("*").eq("token", token).single();
}

async function create(payload: GroupInviteInsert): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_invites")
    .insert({
      ...payload,
      status: payload.status ?? GROUP_INVITE_STATUS.PENDING,
    })
    .select("*")
    .single();
}

async function revoke(groupId: string, inviteId: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_invites")
    .update({ status: GROUP_INVITE_STATUS.REVOKED })
    .eq("id", inviteId)
    .eq("group_id", groupId)
    .eq("status", GROUP_INVITE_STATUS.PENDING)
    .select("*")
    .single();
}

async function accept(inviteId: string): Promise<GroupInvite> {
  const supabase = await sessionService.getClient();
  return supabase
    .from("group_invites")
    .update({ status: GROUP_INVITE_STATUS.ACCEPTED })
    .eq("id", inviteId)
    .eq("status", GROUP_INVITE_STATUS.PENDING)
    .select("*")
    .single();
}

export const groupInvitesService = {
  listByGroup,
  getById,
  getByToken,
  create,
  revoke,
  accept,
  createSignedInviteToken,
  verifySignedInviteToken,
  buildInvitePath,
};
