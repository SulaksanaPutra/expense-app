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
  ERROR_DETAIL_CODES,
  UnauthenticatedError,
  ValidationDomainError,
} from "@/lib/errors";
import { authSession } from "@/lib/auth/session";
import {
  COMMON_CHAR,
  COMMON_ENCODING,
  COMMON_SESSION_BROWSER,
  COMMON_SESSION_DEVICE_LABEL,
  COMMON_SESSION_HARDWARE,
  COMMON_SESSION_ID,
  COMMON_SESSION_LOG_EVENT,
  COMMON_SESSION_OS,
  COMMON_SSO_LABEL,
  COMMON_SSO_STATUS_LABEL,
  DEVICE_TYPE,
  OAUTH_PROVIDER,
  SESSION_REVOKE_SCOPE,
} from "@/types";

async function resolveAuthorizedSession(userId: string): Promise<{
  supabase: Awaited<ReturnType<typeof authSession.getClient>>;
  user: User;
  currentSessionId: string | null;
}> {
  const supabase = await authSession.getClient();
  const authRes = await supabase.auth.getUser();
  if (authRes.error || !authRes.data.user) {
    throw new UnauthenticatedError();
  }
  if (authRes.data.user.id !== userId) {
    throw new AccessDeniedError({
      code: ERROR_DETAIL_CODES.SESSION_ACCESS_DENIED,
    });
  }

  const sessionRes = await supabase.auth.getSession();
  const accessToken = sessionRes.data.session?.access_token;
  let currentSessionId: string | null = null;
  if (accessToken) {
    const parts = accessToken.split(COMMON_CHAR.DOT);
    if (parts.length >= 2) {
      try {
        const payloadJson = Buffer.from(
          parts[1],
          COMMON_ENCODING.BASE64URL,
        ).toString(COMMON_ENCODING.UTF8);
        const parsed = JSON.parse(payloadJson) as { session_id?: unknown };
        if (typeof parsed.session_id === "string" && parsed.session_id.trim()) {
          currentSessionId = parsed.session_id.trim();
        }
      } catch (err) {
        process.stderr.write(
          JSON.stringify({
            event: COMMON_SESSION_LOG_EVENT.DECODE_TOKEN_FAILED,
            error: err instanceof Error ? err.message : String(err),
          }) + "\n",
        );
        currentSessionId = null;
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
  const id =
    currentSessionId?.trim() ||
    COMMON_SESSION_ID.CURRENT_PREFIX + userId.slice(0, 8);
  const nowIso = new Date().toISOString();
  const ua = (meta.userAgent ?? "").trim();

  let deviceLabel: string = COMMON_SESSION_DEVICE_LABEL.DEFAULT_CURRENT;
  let browser: string = COMMON_SESSION_BROWSER.DEFAULT;
  let os: string = COMMON_SESSION_OS.UNKNOWN;
  let deviceType: typeof DEVICE_TYPE.DESKTOP | typeof DEVICE_TYPE.MOBILE =
    DEVICE_TYPE.DESKTOP;

  if (ua) {
    os = COMMON_SESSION_OS.DESKTOP;
    let hardware: string = COMMON_SESSION_HARDWARE.DESKTOP;
    if (/iPhone/i.test(ua)) {
      os = COMMON_SESSION_OS.IOS;
      hardware = COMMON_SESSION_HARDWARE.IPHONE;
      deviceType = DEVICE_TYPE.MOBILE;
    } else if (/iPad/i.test(ua)) {
      os = COMMON_SESSION_OS.IPADOS;
      hardware = COMMON_SESSION_HARDWARE.IPAD;
      deviceType = DEVICE_TYPE.MOBILE;
    } else if (/Android/i.test(ua)) {
      os = COMMON_SESSION_OS.ANDROID;
      hardware = COMMON_SESSION_HARDWARE.ANDROID_DEVICE;
      deviceType = DEVICE_TYPE.MOBILE;
    } else if (/Macintosh|Mac OS X/i.test(ua)) {
      os = COMMON_SESSION_OS.MACOS;
      hardware = COMMON_SESSION_HARDWARE.MAC;
    } else if (/Windows/i.test(ua)) {
      os = COMMON_SESSION_OS.WINDOWS;
      hardware = COMMON_SESSION_HARDWARE.WINDOWS_PC;
    } else if (/Linux/i.test(ua)) {
      os = COMMON_SESSION_OS.LINUX;
      hardware = COMMON_SESSION_HARDWARE.LINUX_WORKSTATION;
    }

    if (/Edg\//i.test(ua)) {
      browser = COMMON_SESSION_BROWSER.EDGE;
    } else if (/Firefox\//i.test(ua)) {
      browser = COMMON_SESSION_BROWSER.FIREFOX;
    } else if (/Chrome\//i.test(ua) || /CriOS\//i.test(ua)) {
      browser = COMMON_SESSION_BROWSER.CHROME;
    } else if (/Safari\//i.test(ua)) {
      browser =
        deviceType === DEVICE_TYPE.MOBILE
          ? COMMON_SESSION_BROWSER.SAFARI_MOBILE
          : COMMON_SESSION_BROWSER.SAFARI;
    }

    deviceLabel =
      deviceType === DEVICE_TYPE.MOBILE
        ? `${hardware} · ${browser}`
        : `${hardware} · ${browser} (${os})`;
  }

  const cleanIp =
    meta.ipAddress?.split(COMMON_CHAR.COMMA)[0]?.trim() ||
    COMMON_SESSION_DEVICE_LABEL.LOCALHOST_IP;
  const cleanLocation =
    meta.location?.trim() || COMMON_SESSION_DEVICE_LABEL.CURRENT_LOCATION;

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
    primaryProvider === OAUTH_PROVIDER.GOOGLE ||
    providers.includes(OAUTH_PROVIDER.GOOGLE) ||
    identityProviders.includes(OAUTH_PROVIDER.GOOGLE);

  return {
    sso: {
      googleConnected,
      email,
      providerLabel: COMMON_SSO_LABEL.GOOGLE_WORKSPACE,
      statusLabel: googleConnected
        ? COMMON_SSO_STATUS_LABEL.ACTIVE
        : COMMON_SSO_STATUS_LABEL.AVAILABLE,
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
  const trimmedSessionId = request.sessionId?.trim();
  if (!request.scope && !trimmedSessionId) {
    throw new ValidationDomainError();
  }
  const currentFallbackId =
    COMMON_SESSION_ID.CURRENT_PREFIX + userId.slice(0, 8);
  const resolvedScope:
    typeof SESSION_REVOKE_SCOPE.OTHERS | typeof SESSION_REVOKE_SCOPE.LOCAL =
    request.scope ??
    (trimmedSessionId === (currentSessionId || currentFallbackId)
      ? SESSION_REVOKE_SCOPE.LOCAL
      : SESSION_REVOKE_SCOPE.OTHERS);

  const signOutRes = await supabase.auth.signOut({ scope: resolvedScope });
  if (signOutRes.error) {
    throw new DatabaseOperationError({
      code: ERROR_DETAIL_CODES.SESSION_REVOKE_FAILED,
      supabaseMessage: signOutRes.error.message,
    });
  }

  if (resolvedScope === SESSION_REVOKE_SCOPE.LOCAL) {
    return {
      scope: SESSION_REVOKE_SCOPE.LOCAL,
      signedOutLocal: true,
      sessions: [],
    };
  }

  return {
    scope: SESSION_REVOKE_SCOPE.OTHERS,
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
  return revoke(userId, { scope: SESSION_REVOKE_SCOPE.OTHERS }, meta);
}

export const securitySessionsService = {
  listByUser,
  revoke,
  revokeAllOthers,
};
