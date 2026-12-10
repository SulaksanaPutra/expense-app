import type { User } from "@supabase/supabase-js";
import type {
  ActiveDeviceSessionOutput,
  GetSecuritySessionsOutput,
  RevokeSessionsOutput,
  RevokeSessionsRequest,
} from "@/dto/security-sessions";
import {
  AccessDeniedError,
  DatabaseOperationError,
  UnauthenticatedError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";

async function resolveAuthorizedSession(userId: string): Promise<{
  supabase: Awaited<ReturnType<typeof sessionService.getClient>>;
  user: User;
  currentSessionId: string | null;
}> {
  const supabase = await sessionService.getClient();
  const authRes = await supabase.auth.getUser();
  if (authRes.error || !authRes.data.user) {
    throw new UnauthenticatedError();
  }
  if (authRes.data.user.id !== userId) {
    throw new AccessDeniedError({ code: "SESSION_ACCESS_DENIED" });
  }

  const sessionRes = await supabase.auth.getSession();
  const accessToken = sessionRes.data.session?.access_token;
  let currentSessionId: string | null = null;
  if (accessToken) {
    const parts = accessToken.split(".");
    if (parts.length >= 2) {
      const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
      const parsed = JSON.parse(payloadJson) as { session_id?: unknown };
      if (typeof parsed.session_id === "string" && parsed.session_id.trim()) {
        currentSessionId = parsed.session_id.trim();
      }
    }
  }

  return {
    supabase,
    user: authRes.data.user,
    currentSessionId,
  };
}

function buildCurrentDeviceSession(
  userId: string,
  meta: {
    userAgent?: string | null;
    ipAddress?: string | null;
    location?: string | null;
  },
  currentSessionId: string | null,
): ActiveDeviceSessionOutput {
  const id = currentSessionId?.trim() || `session-current-${userId.slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  const ua = (meta.userAgent ?? "").trim();

  let deviceLabel = "Web Browser · Current Session";
  let browser = "Browser";
  let os = "Unknown OS";
  let deviceType: "desktop" | "mobile" = "desktop";

  if (ua) {
    os = "Desktop";
    let hardware = "Desktop";
    if (/iPhone/i.test(ua)) {
      os = "iOS";
      hardware = "iPhone";
      deviceType = "mobile";
    } else if (/iPad/i.test(ua)) {
      os = "iPadOS";
      hardware = "iPad";
      deviceType = "mobile";
    } else if (/Android/i.test(ua)) {
      os = "Android";
      hardware = "Android Device";
      deviceType = "mobile";
    } else if (/Macintosh|Mac OS X/i.test(ua)) {
      os = "macOS";
      hardware = "Mac";
    } else if (/Windows/i.test(ua)) {
      os = "Windows";
      hardware = "Windows PC";
    } else if (/Linux/i.test(ua)) {
      os = "Linux";
      hardware = "Linux Workstation";
    }

    if (/Edg\//i.test(ua)) {
      browser = "Edge";
    } else if (/Firefox\//i.test(ua)) {
      browser = "Firefox";
    } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
      browser = "Chrome";
    } else if (/Safari\//i.test(ua)) {
      browser = deviceType === "mobile" ? "Safari Mobile" : "Safari";
    }

    deviceLabel =
      deviceType === "mobile"
        ? `${hardware} · ${browser}`
        : `${hardware} · ${browser} (${os})`;
  }

  const cleanIp = meta.ipAddress?.split(",")[0]?.trim() || "127.0.0.1";
  const cleanLocation = meta.location?.trim() || "Current session";

  return {
    id,
    deviceLabel,
    browser,
    os,
    deviceType,
    location: cleanLocation,
    ipAddress: cleanIp,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    isCurrent: true,
  };
}

async function listByUser(
  userId: string,
  meta: {
    userAgent?: string | null;
    ipAddress?: string | null;
    location?: string | null;
  } = {},
): Promise<GetSecuritySessionsOutput> {
  const { user, currentSessionId } = await resolveAuthorizedSession(userId);
  const email = user.email ?? "";
  const providers = Array.isArray(user.app_metadata?.providers)
    ? (user.app_metadata.providers as unknown[]).filter(
        (p): p is string => typeof p === "string",
      )
    : [];
  const primaryProvider =
    typeof user.app_metadata?.provider === "string"
      ? user.app_metadata.provider
      : "";
  const identityProviders = Array.isArray(user.identities)
    ? user.identities.map((i) => i.provider)
    : [];
  const googleConnected =
    primaryProvider === "google" ||
    providers.includes("google") ||
    identityProviders.includes("google");

  return {
    sso: {
      googleConnected,
      email,
      providerLabel: "Google Workspace SSO",
      statusLabel: googleConnected ? "Active" : "Available",
      twoFactorEnforced: googleConnected,
    },
    passkeys: [],
    sessions: [buildCurrentDeviceSession(userId, meta, currentSessionId)],
  };
}

async function revoke(
  userId: string,
  request: RevokeSessionsRequest,
  meta: {
    userAgent?: string | null;
    ipAddress?: string | null;
    location?: string | null;
  } = {},
): Promise<RevokeSessionsOutput> {
  const { supabase, currentSessionId } = await resolveAuthorizedSession(userId);
  const currentFallbackId = `session-current-${userId.slice(0, 8)}`;
  const resolvedScope: "others" | "local" =
    request.scope ??
    (request.sessionId?.trim() === (currentSessionId || currentFallbackId)
      ? "local"
      : "others");

  const signOutRes = await supabase.auth.signOut({ scope: resolvedScope });
  if (signOutRes.error) {
    throw new DatabaseOperationError({
      code: "SESSION_REVOKE_FAILED",
      supabaseMessage: signOutRes.error.message,
    });
  }

  if (resolvedScope === "local") {
    return {
      scope: "local",
      signedOutLocal: true,
      sessions: [],
    };
  }

  return {
    scope: "others",
    signedOutLocal: false,
    sessions: [buildCurrentDeviceSession(userId, meta, currentSessionId)],
  };
}

async function revokeAllOthers(
  userId: string,
  meta: {
    userAgent?: string | null;
    ipAddress?: string | null;
    location?: string | null;
  } = {},
): Promise<RevokeSessionsOutput> {
  return revoke(userId, { scope: "others" }, meta);
}

export const securitySessionsService = {
  listByUser,
  revoke,
  revokeAllOthers,
};
