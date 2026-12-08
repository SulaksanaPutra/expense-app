import type { GoogleOAuthRequest, SendMagicLinkRequest } from "@/dto/auth";
import type { ActionResult } from "@/dto/common";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import { getRequestSupabaseClient } from "./session.service";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const SAFE_OAUTH_ERROR_MESSAGES: Record<string, string> = {
  access_denied: "Sign-in was cancelled or denied. Please try again.",
  otp_expired:
    "Your sign-in link is invalid or has expired. Please request a new one.",
  server_error:
    "Authentication service is temporarily unavailable. Please try again.",
  temporarily_unavailable:
    "Authentication service is temporarily unavailable. Please try again.",
};

const GENERIC_AUTH_ERROR_MESSAGE =
  "Authentication failed. Please try signing in again.";

export interface SendMagicLinkOutput {
  sent: boolean;
}

export interface GoogleOAuthOutput {
  url: string;
}

export interface AuthCallbackRequest {
  code?: string | null;
  oauthError?: string | null;
  next?: string | null;
  origin: string;
}

export interface AuthCallbackOutput {
  redirectUrl: string;
  userId?: string;
}

export interface SignOutRequest {
  redirectTo?: string | null;
  origin: string;
}

export interface SignOutOutput {
  redirectUrl: string;
  clearSupabaseCookies: boolean;
}

function resolveSafeOAuthError(oauthError: string | null | undefined): string {
  const code = (oauthError ?? "").trim().toLowerCase();
  return SAFE_OAUTH_ERROR_MESSAGES[code] ?? GENERIC_AUTH_ERROR_MESSAGE;
}

export async function sendMagicLink(
  request: SendMagicLinkRequest,
  origin: string,
): Promise<ActionResult<SendMagicLinkOutput>> {
  if (!hasSupabaseEnv()) {
    return {
      ok: false,
      status: 503,
      code: "SUPABASE_UNCONFIGURED",
      error: "Supabase environment is not configured.",
    };
  }

  const email = (request.email ?? "").trim();
  if (!email) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_EMAIL",
      error: "Enter your email address.",
    };
  }

  if (!EMAIL_PATTERN.test(email)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_EMAIL",
      error: "Enter an email address in the format you@example.com.",
    };
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SUPABASE_UNCONFIGURED",
      error: "Supabase environment is not configured.",
    };
  }

  const safeNext = sanitizeRedirectPath(
    request.redirectTo,
    DEFAULT_AUTH_REDIRECT,
  );
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", safeNext);

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: callbackUrl.toString(),
    },
  });

  if (error) {
    const maybeErr = error as {
      status?: unknown;
      code?: unknown;
      message?: string;
    };
    const status =
      typeof maybeErr.status === "number" &&
      maybeErr.status >= 400 &&
      maybeErr.status < 600
        ? maybeErr.status
        : 400;
    const code =
      typeof maybeErr.code === "string" && maybeErr.code
        ? maybeErr.code
        : "MAGIC_LINK_FAILED";

    return {
      ok: false,
      status,
      code,
      error: error.message || "Unable to send magic link. Please try again.",
    };
  }

  return {
    ok: true,
    data: { sent: true },
  };
}

export async function initiateGoogleOAuth(
  request: GoogleOAuthRequest,
  origin: string,
): Promise<ActionResult<GoogleOAuthOutput>> {
  if (!hasSupabaseEnv()) {
    return {
      ok: false,
      status: 503,
      code: "SUPABASE_UNCONFIGURED",
      error: "Supabase environment is not configured.",
    };
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      code: "SUPABASE_UNCONFIGURED",
      error: "Supabase environment is not configured.",
    };
  }

  const safeNext = sanitizeRedirectPath(
    request.redirectTo,
    DEFAULT_AUTH_REDIRECT,
  );
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", safeNext);

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl.toString(),
    },
  });

  if (error || !data?.url) {
    return {
      ok: false,
      status: 400,
      code: "OAUTH_FAILED",
      error: error?.message || "Unable to start Google sign-in.",
    };
  }

  return {
    ok: true,
    data: { url: data.url },
  };
}

export async function handleAuthCallback(
  request: AuthCallbackRequest,
): Promise<ActionResult<AuthCallbackOutput>> {
  const nextPath = sanitizeRedirectPath(request.next, DEFAULT_AUTH_REDIRECT);

  if (request.oauthError || !request.code) {
    const loginUrl = new URL("/login", request.origin);
    loginUrl.searchParams.set("error", resolveSafeOAuthError(request.oauthError));
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set("next", nextPath);
    }
    return {
      ok: true,
      data: { redirectUrl: loginUrl.toString() },
    };
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    const loginUrl = new URL("/login", request.origin);
    loginUrl.searchParams.set(
      "error",
      "Authentication service is temporarily unavailable. Please try again.",
    );
    return {
      ok: true,
      data: { redirectUrl: loginUrl.toString() },
    };
  }

  const { data, error } = await supabase.auth.exchangeCodeForSession(
    request.code,
  );

  if (error) {
    const loginUrl = new URL("/login", request.origin);
    loginUrl.searchParams.set(
      "error",
      "Your sign-in link is invalid or has expired. Please request a new one.",
    );
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set("next", nextPath);
    }
    return {
      ok: true,
      data: { redirectUrl: loginUrl.toString() },
    };
  }

  const user = data?.user;
  if (user?.email && typeof supabase.from === "function") {
    try {
      const metadata = user.user_metadata as Record<string, unknown> | undefined;
      const metaFullName =
        typeof metadata?.full_name === "string"
          ? metadata.full_name.trim()
          : "";
      const metaName =
        typeof metadata?.name === "string" ? metadata.name.trim() : "";
      const fallbackName = user.email.split("@")[0] || "LedgerSplit User";

      await supabase.from("users").upsert(
        {
          id: user.id,
          email: user.email,
          full_name: metaFullName || metaName || fallbackName,
        },
        { onConflict: "id", ignoreDuplicates: true },
      );
    } catch {
      // Non-fatal profile sync failure during OAuth callback.
    }
  }

  return {
    ok: true,
    data: {
      redirectUrl: new URL(nextPath, request.origin).toString(),
      userId: user?.id,
    },
  };
}

export async function signOutUser(
  request: SignOutRequest,
): Promise<ActionResult<SignOutOutput>> {
  let signOutFailed = false;

  if (hasSupabaseEnv()) {
    try {
      const supabase = await getRequestSupabaseClient();
      if (supabase) {
        const { error } = await supabase.auth.signOut();
        if (error) {
          signOutFailed = true;
        }
      } else {
        signOutFailed = true;
      }
    } catch {
      signOutFailed = true;
    }
  } else {
    signOutFailed = true;
  }

  const redirectTarget = sanitizeRedirectPath(request.redirectTo, "/login");
  const finalTarget =
    redirectTarget === "/dashboard" && !request.redirectTo
      ? "/login"
      : redirectTarget;

  return {
    ok: true,
    data: {
      redirectUrl: new URL(finalTarget, request.origin).toString(),
      clearSupabaseCookies: signOutFailed,
    },
  };
}

export async function handlePasskeyProxy(): Promise<ActionResult<never>> {
  return {
    ok: false,
    status: 501,
    code: "PASSKEY_UNSUPPORTED",
    error:
      "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
  };
}
