import { createHmac, timingSafeEqual } from "node:crypto";
import type {
  InviteTokenResource,
  VerifyInviteTokenResponse,
} from "@/dto/service-internals";
import { ServiceNotConfiguredError, ValidationDomainError } from "@/lib/errors";
import { GROUP_INVITE_STATUS } from "@/types";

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
    throw new ServiceNotConfiguredError({
      code: "INVITE_TOKEN_SECRET_MISSING",
    });
  }

  return DEV_FALLBACK_SECRET;
}

function signPayloadEncoded(payloadB64: string, secret: string): string {
  return createHmac("sha256", secret).update(payloadB64).digest("base64url");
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
  const issuedAtMs = params.issuedAtMs ?? Date.now();
  if (
    !params.groupId ||
    !params.slug ||
    !Number.isInteger(version) ||
    version < 1 ||
    !Number.isFinite(issuedAtMs)
  ) {
    throw new ValidationDomainError({ code: "INVALID_INVITE_TOKEN_PARAMS" });
  }

  const payload: InviteTokenResource = {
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
}): VerifyInviteTokenResponse {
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
      message:
        "This invite link has an invalid signature or was tampered with.",
    };
  }

  let parsed: unknown;
  try {
    if (!payloadB64 || payloadB64.length % 4 === 1) {
      return {
        ok: false,
        code: "MALFORMED_TOKEN",
        message: "This invite token could not be decoded.",
      };
    }
    const decodedBuf = Buffer.from(payloadB64, "base64url");
    if (decodedBuf.toString("base64url") !== payloadB64) {
      return {
        ok: false,
        code: "MALFORMED_TOKEN",
        message: "This invite token could not be decoded.",
      };
    }
    parsed = JSON.parse(decodedBuf.toString("utf8"));
  } catch (err) {
    console.warn("[invite-token] Token decode failed:", err);
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite token could not be decoded.",
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite token payload is invalid.",
    };
  }

  const candidate = parsed as Partial<InviteTokenResource>;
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

  if (
    candidate.exp !== undefined &&
    (typeof candidate.exp !== "number" || !Number.isFinite(candidate.exp))
  ) {
    return {
      ok: false,
      code: "MALFORMED_TOKEN",
      message: "This invite token payload is invalid.",
    };
  }

  if (candidate.s !== params.expectedSlug) {
    return {
      ok: false,
      code: "MISMATCHED_SLUG",
      message: "This invite token does not match the requested group.",
    };
  }

  const nowMs =
    typeof params.nowMs === "number" && Number.isFinite(params.nowMs)
      ? params.nowMs
      : Date.now();
  if (typeof candidate.exp === "number" && nowMs > candidate.exp) {
    return {
      ok: false,
      code: GROUP_INVITE_STATUS.EXPIRED,
      message:
        "This invite link has expired. Ask a group admin for a new link.",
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
      code: GROUP_INVITE_STATUS.EXPIRED,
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
      code: GROUP_INVITE_STATUS.REVOKED,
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
