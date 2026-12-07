import type { User } from "@supabase/supabase-js";
import type {
  ActiveDeviceSessionResource,
  DeviceType,
  EnrolledPasskeyResource,
  SecuritySessionsResource,
  SessionRevocationScope,
  SsoProviderStatusResource,
} from "@/dto/settings";
import type { SettingsSupabaseClient } from "./settlement-handles";

export type EnrolledPasskey = EnrolledPasskeyResource;
export type ActiveDeviceSession = ActiveDeviceSessionResource;
export type SsoProviderStatus = SsoProviderStatusResource;
export type SecuritySessionsData = SecuritySessionsResource;
export type { SessionRevocationScope };

export interface RequestDeviceMeta {
  userAgent?: string | null;
  ipAddress?: string | null;
  location?: string | null;
  currentSessionId?: string | null;
}

export function parseUserAgentToDevice(userAgent: string | null | undefined): {
  deviceLabel: string;
  browser: string;
  os: string;
  deviceType: DeviceType;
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
  let deviceType: DeviceType = "desktop";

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
): SsoProviderStatusResource {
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
): ActiveDeviceSessionResource {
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
): SecuritySessionsResource {
  return {
    sso: extractSsoStatus(user),
    passkeys: [],
    sessions: [buildCurrentDeviceSession(user.id, meta)],
  };
}

export async function revokeUserSessionsByScope(params: {
  supabase: SettingsSupabaseClient;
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
      sessions: ActiveDeviceSessionResource[];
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

export async function listSupabasePasskeys(
  supabase: SettingsSupabaseClient,
): Promise<EnrolledPasskeyResource[]> {
  if (typeof supabase.auth.passkey?.list !== "function") {
    return [];
  }

  try {
    const { data, error } = await supabase.auth.passkey.list();
    if (error || !Array.isArray(data)) {
      return [];
    }

    return data.map((item) => ({
      id: item.id,
      credentialId: item.id,
      name: item.friendly_name?.trim() || "Passkey",
      createdAt: item.created_at,
      lastUsedAt: item.last_used_at ?? null,
      provider: "supabase",
    }));
  } catch {
    return [];
  }
}

export async function deleteSupabasePasskey(
  supabase: SettingsSupabaseClient,
  passkeyId: string,
): Promise<
  | {
      ok: true;
      removedPasskeyId: string;
      passkeys: EnrolledPasskeyResource[];
    }
  | { ok: false; status: number; message: string }
> {
  if (typeof supabase.auth.passkey?.delete !== "function") {
    return {
      ok: false,
      status: 501,
      message:
        "Passkey deletion is managed via Supabase Auth (supabase.auth.passkey.delete).",
    };
  }

  const { error: deleteError } = await supabase.auth.passkey.delete({
    passkeyId,
  });

  if (deleteError) {
    return {
      ok: false,
      status: 400,
      message: deleteError.message || "Failed to remove passkey.",
    };
  }

  const passkeys = await listSupabasePasskeys(supabase);
  return {
    ok: true,
    removedPasskeyId: passkeyId,
    passkeys,
  };
}
