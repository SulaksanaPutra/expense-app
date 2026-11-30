import type { SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "@/types/database";

export interface EnrolledPasskey {
  id: string;
  credentialId: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  provider: "supabase";
}

export interface ActiveDeviceSession {
  id: string;
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: "desktop" | "mobile";
  location: string;
  ipAddress: string;
  createdAt: string;
  lastActiveAt: string;
  isCurrent: boolean;
}

export interface SsoProviderStatus {
  googleConnected: boolean;
  email: string;
  providerLabel: string;
  statusLabel: string;
  twoFactorEnforced: boolean;
}

export interface SecuritySessionsData {
  sso: SsoProviderStatus;
  passkeys: EnrolledPasskey[];
  sessions: ActiveDeviceSession[];
}

export interface RequestDeviceMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
  location?: string | null;
  currentSessionId?: string | null;
}

export type SessionRevocationScope = "others" | "local";

export function parseUserAgentToDevice(userAgent: string | null | undefined): {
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

export function extractSessionIdFromJwt(
  accessToken: string | null | undefined,
): string | null {
  if (!accessToken || typeof accessToken !== "string") return null;
  const parts = accessToken.split(".");
  if (parts.length < 2) return null;
  try {
    const payloadJson = Buffer.from(parts[1], "base64url").toString("utf8");
    const parsed = JSON.parse(payloadJson) as { session_id?: unknown };
    return typeof parsed.session_id === "string" && parsed.session_id.trim()
      ? parsed.session_id.trim()
      : null;
  } catch {
    return null;
  }
}

export function extractSsoStatus(
  user: Pick<User, "email" | "app_metadata" | "identities">,
): SsoProviderStatus {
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

export function resolveCurrentSessionId(
  userId: string,
  currentSessionId: string | null | undefined,
): string {
  return currentSessionId?.trim() || `session-current-${userId.slice(0, 8)}`;
}

export function buildCurrentDeviceSession(
  userId: string,
  meta: RequestDeviceMeta = {},
): ActiveDeviceSession {
  const currentId = resolveCurrentSessionId(userId, meta.currentSessionId);
  const nowIso = new Date().toISOString();
  const parsed = parseUserAgentToDevice(meta.userAgent);
  const cleanIp = meta.ipAddress?.split(",")[0]?.trim() || "127.0.0.1";
  const cleanLocation = meta.location?.trim() || "Current session";

  return {
    id: currentId,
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

export function buildSecuritySessionsData(
  user: Pick<User, "id" | "email" | "app_metadata" | "identities">,
  meta: RequestDeviceMeta = {},
): SecuritySessionsData {
  return {
    sso: extractSsoStatus(user),
    passkeys: [],
    sessions: [buildCurrentDeviceSession(user.id, meta)],
  };
}

export async function revokeUserSessionsByScope(params: {
  supabase: SupabaseClient<Database>;
  user: User;
  scope: SessionRevocationScope;
  currentSessionId: string | null;
  requestMeta?: RequestDeviceMeta;
}): Promise<
  | {
      ok: true;
      scope: SessionRevocationScope;
      revokedCurrentSession: boolean;
      message: string;
      sessions: ActiveDeviceSession[];
    }
  | { ok: false; status: number; message: string }
> {
  const { error } = await params.supabase.auth.signOut({
    scope: params.scope,
  });

  if (error) {
    return {
      ok: false,
      status: 500,
      message:
        error.message ||
        (params.scope === "local"
          ? "Failed to sign out current device."
          : "Failed to sign out other devices."),
    };
  }

  if (params.scope === "local") {
    return {
      ok: true,
      scope: "local",
      revokedCurrentSession: true,
      message: "Signed out current device.",
      sessions: [],
    };
  }

  const currentSession = buildCurrentDeviceSession(params.user.id, {
    ...params.requestMeta,
    currentSessionId: params.currentSessionId,
  });

  return {
    ok: true,
    scope: "others",
    revokedCurrentSession: false,
    message: "Signed out all other devices.",
    sessions: [currentSession],
  };
}
