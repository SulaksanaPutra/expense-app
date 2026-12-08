import type { User as AuthUser } from "@supabase/supabase-js";
import type {
  ActiveDeviceSessionOutput,
  GetSecuritySessionsOutput,
  RevokeSessionsOutput,
  RevokeSessionsRequest,
  SsoProviderStatusOutput,
} from "@/dto/security-sessions";
import {
  AccessDeniedError,
  DatabaseOperationError,
  UnauthenticatedError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";

function extractSessionIdFromJwt(accessToken: string | null | undefined): string | null {
  if (!accessToken) {
    return null;
  }
  const parts = accessToken.split(".");
  if (parts.length < 2) {
    return null;
  }
  const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
  const parsed = JSON.parse(payloadJson) as { session_id?: unknown };
  return typeof parsed.session_id === "string" && parsed.session_id.trim()
    ? parsed.session_id.trim()
    : null;
}

function parseUserAgentToDevice(userAgent: string | null | undefined): {
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile";
} {
  const ua = (userAgent ?? "").trim();
  if (!ua) {
    return {
      deviceLabel: "Web Browser · Current Session",
      browser: "Browser",
      os: "Unknown OS",
      deviceType: "desktop",
    };
  }

  let os = "Desktop";
  let hardware = "Desktop";
  let deviceType: "desktop" | "mobile" = "desktop";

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

  let browser = "Browser";
  if (/Edg\//i.test(ua)) {
    browser = "Edge";
  } else if (/Firefox\//i.test(ua)) {
    browser = "Firefox";
  } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
    browser = "Chrome";
  } else if (/Safari\//i.test(ua)) {
    browser = deviceType === "mobile" ? "Safari Mobile" : "Safari";
  }

  const deviceLabel =
    deviceType === "mobile"
      ? `${hardware} · ${browser}`
      : `${hardware} · ${browser} (${os})`;

  return { deviceLabel, browser, os, deviceType };
}

function buildCurrentDeviceSession(
  userId: string,
  meta: { userAgent?: string | null; ipAddress?: string | null; location?: string | null },
  currentSessionId: string | null,
): ActiveDeviceSessionOutput {
  const id = currentSessionId?.trim() || `session-current-${userId.slice(0, 8)}`;
  const nowIso = new Date().toISOString();
  const parsed = parseUserAgentToDevice(meta.userAgent);
  const cleanIp = meta.ipAddress?.split(",")[0]?.trim() || "127.0.0.1";
  const cleanLocation = meta.location?.trim() || "Current session";

  return {
    id,
    deviceLabel: parsed.deviceLabel,
    browser: parsed.browser,
    os: parsed.os,
    deviceType: parsed.deviceType,
    location: cleanLocation,
    ipAddress: cleanIp,
    createdAt: nowIso,
    lastActiveAt: nowIso,
    isCurrent: true,
  };
}

function extractSsoStatus(user: AuthUser): SsoProviderStatusOutput {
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
    googleConnected,
    email,
    providerLabel: "Google Workspace SSO",
    statusLabel: googleConnected ? "Active" : "Available",
    twoFactorEnforced: googleConnected,
  };
}

async function listByUser(
  userId: string,
  meta: { userAgent?: string | null; ipAddress?: string | null; location?: string | null } = {},
): Promise<GetSecuritySessionsOutput> {
  const supabase = await sessionService.getClient();
  const authRes = await supabase.auth.getUser();
  if (authRes.error || !authRes.data.user) {
    throw new UnauthenticatedError();
  }
  if (authRes.data.user.id !== userId) {
    throw new AccessDeniedError({ code: "SESSION_ACCESS_DENIED" });
  }

  const sessionRes = await supabase.auth.getSession();
  const currentSessionId = extractSessionIdFromJwt(
    sessionRes.data.session?.access_token,
  );

  return {
    sso: extractSsoStatus(authRes.data.user),
    passkeys: [],
    sessions: [buildCurrentDeviceSession(userId, meta, currentSessionId)],
  };
}

async function revoke(
  userId: string,
  request: RevokeSessionsRequest,
  meta: { userAgent?: string | null; ipAddress?: string | null; location?: string | null } = {},
): Promise<RevokeSessionsOutput> {
  const supabase = await sessionService.getClient();
  const authRes = await supabase.auth.getUser();
  if (authRes.error || !authRes.data.user) {
    throw new UnauthenticatedError();
  }
  if (authRes.data.user.id !== userId) {
    throw new AccessDeniedError({ code: "SESSION_ACCESS_DENIED" });
  }

  const sessionRes = await supabase.auth.getSession();
  const currentSessionId = extractSessionIdFromJwt(
    sessionRes.data.session?.access_token,
  );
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
  meta: { userAgent?: string | null; ipAddress?: string | null; location?: string | null } = {},
): Promise<RevokeSessionsOutput> {
  return revoke(userId, { scope: "others" }, meta);
}

export const securitySessionsService = {
  listByUser,
  revoke,
  revokeAllOthers,
};
