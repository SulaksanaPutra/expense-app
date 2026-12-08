import type { GoogleOAuthRequest, SendMagicLinkRequest } from "@/dto/auth";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import {
  AppError,
  BadRequestError,
  ServiceUnavailableError,
} from "@/lib/errors";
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
): Promise<SendMagicLinkOutput> {
  if (!hasSupabaseEnv()) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_UNCONFIGURED",
    );
  }

  const email = (request.email ?? "").trim();
  if (!email) {
    throw new BadRequestError("Enter your email address.", "INVALID_EMAIL");
  }

  if (!EMAIL_PATTERN.test(email)) {
    throw new BadRequestError(
      "Enter an email address in the format you@example.com.",
      "INVALID_EMAIL",
    );
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_UNCONFIGURED",
    );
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

    throw new AppError(
      error.message || "Unable to send magic link. Please try again.",
      status,
      code,
    );
  }

  return { sent: true };
}

export async function initiateGoogleOAuth(
  request: GoogleOAuthRequest,
  origin: string,
): Promise<GoogleOAuthOutput> {
  if (!hasSupabaseEnv()) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_UNCONFIGURED",
    );
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    throw new ServiceUnavailableError(
      "Supabase environment is not configured.",
      "SUPABASE_UNCONFIGURED",
    );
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
    throw new BadRequestError(
      error?.message || "Unable to start Google sign-in.",
      "OAUTH_FAILED",
    );
  }

  return { url: data.url };
}

export async function handleAuthCallback(
  request: AuthCallbackRequest,
): Promise<AuthCallbackOutput> {
  const nextPath = sanitizeRedirectPath(request.next, DEFAULT_AUTH_REDIRECT);

  if (request.oauthError || !request.code) {
    const loginUrl = new URL("/login", request.origin);
    loginUrl.searchParams.set("error", resolveSafeOAuthError(request.oauthError));
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set("next", nextPath);
    }
    return { redirectUrl: loginUrl.toString() };
  }

  const supabase = await getRequestSupabaseClient();
  if (!supabase) {
    const loginUrl = new URL("/login", request.origin);
    loginUrl.searchParams.set(
      "error",
      "Authentication service is temporarily unavailable. Please try again.",
    );
    return { redirectUrl: loginUrl.toString() };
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
    return { redirectUrl: loginUrl.toString() };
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
    redirectUrl: new URL(nextPath, request.origin).toString(),
    userId: user?.id,
  };
}

export async function signOutUser(
  request: SignOutRequest,
): Promise<SignOutOutput> {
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
    redirectUrl: new URL(finalTarget, request.origin).toString(),
    clearSupabaseCookies: signOutFailed,
  };
}

export async function handlePasskeyProxy(): Promise<never> {
  throw new AppError(
    "Passkey sign-in is not enabled on this server yet. Use Magic Link or Google instead.",
    501,
    "PASSKEY_UNSUPPORTED",
  );
}
