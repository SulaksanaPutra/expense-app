import type {
  AuthCallbackOutput,
  AuthCallbackRequest,
  GoogleOAuthOutput,
  GoogleOAuthRequest,
  SendMagicLinkOutput,
  SendMagicLinkRequest,
  SignOutOutput,
  SignOutRequest,
} from "@/dto/auth";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import {
  DomainConflictError,
  ServiceNotConfiguredError,
  ValidationDomainError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";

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

async function prepareAuthRedirect(
  redirectTo: string | undefined,
  origin: string,
): Promise<{
  supabase: Awaited<ReturnType<typeof sessionService.getClient>>;
  callbackUrl: string;
}> {
  const supabase = await sessionService.getClient();
  const safeNext = sanitizeRedirectPath(redirectTo, DEFAULT_AUTH_REDIRECT);
  const callbackUrl = new URL("/auth/callback", origin);
  callbackUrl.searchParams.set("next", safeNext);
  return {
    supabase,
    callbackUrl: callbackUrl.toString(),
  };
}

async function sendMagicLink(
  request: SendMagicLinkRequest,
  origin: string,
): Promise<SendMagicLinkOutput> {
  if (!hasSupabaseEnv()) {
    throw new ServiceNotConfiguredError({ code: "SUPABASE_UNCONFIGURED" });
  }

  const email = (request.email ?? "").trim();
  if (!email || !EMAIL_PATTERN.test(email)) {
    throw new ValidationDomainError({ code: "INVALID_EMAIL" });
  }

  const { supabase, callbackUrl } = await prepareAuthRedirect(
    request.redirectTo,
    origin,
  );

  const otpResult = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: callbackUrl,
    },
  });

  if (otpResult.error) {
    throw new ValidationDomainError({ code: "MAGIC_LINK_FAILED" });
  }

  return { sent: true };
}

async function initiateGoogleOAuth(
  request: GoogleOAuthRequest,
  origin: string,
): Promise<GoogleOAuthOutput> {
  if (!hasSupabaseEnv()) {
    throw new ServiceNotConfiguredError({ code: "SUPABASE_UNCONFIGURED" });
  }

  const { supabase, callbackUrl } = await prepareAuthRedirect(
    request.redirectTo,
    origin,
  );

  const oauthResult = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl,
    },
  });

  if (oauthResult.error || !oauthResult.data?.url) {
    throw new DomainConflictError({ code: "OAUTH_FAILED" });
  }

  return { url: oauthResult.data.url };
}

async function handleCallback(
  request: AuthCallbackRequest,
): Promise<AuthCallbackOutput> {
  const nextPath = sanitizeRedirectPath(request.next, DEFAULT_AUTH_REDIRECT);

  if (request.oauthError || !request.code) {
    const loginUrl = new URL("/login", request.origin);
    const oauthCode = (request.oauthError ?? "").trim().toLowerCase();
    const safeError = Object.hasOwn(SAFE_OAUTH_ERROR_MESSAGES, oauthCode)
      ? (SAFE_OAUTH_ERROR_MESSAGES[oauthCode] ?? GENERIC_AUTH_ERROR_MESSAGE)
      : GENERIC_AUTH_ERROR_MESSAGE;
    loginUrl.searchParams.set("error", safeError);
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set("next", nextPath);
    }
    return { redirectUrl: loginUrl.toString() };
  }

  if (!hasSupabaseEnv()) {
    const loginUrl = new URL("/login", request.origin);
    loginUrl.searchParams.set(
      "error",
      "Authentication service is temporarily unavailable. Please try again.",
    );
    return { redirectUrl: loginUrl.toString() };
  }

  const supabase = await sessionService.getClient();
  const exchangeResult = await supabase.auth.exchangeCodeForSession(
    request.code,
  );

  if (exchangeResult.error) {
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

  const user = exchangeResult.data?.user;
  let userProfile: AuthCallbackOutput["userProfile"];
  if (user?.email) {
    const metadata = user.user_metadata as Record<string, unknown> | undefined;
    const metaFullName =
      typeof metadata?.full_name === "string" ? metadata.full_name.trim() : "";
    const metaName =
      typeof metadata?.name === "string" ? metadata.name.trim() : "";
    const fallbackName = user.email.split("@")[0] || "LedgerSplit User";

    userProfile = {
      id: user.id,
      email: user.email,
      fullName: metaFullName || metaName || fallbackName,
    };
  }

  return {
    redirectUrl: new URL(nextPath, request.origin).toString(),
    userId: user?.id,
    ...(userProfile ? { userProfile } : {}),
  };
}

async function signOut(request: SignOutRequest): Promise<SignOutOutput> {
  let signOutFailed = false;

  if (hasSupabaseEnv()) {
    const supabase = await sessionService.getClient();
    const signOutResult = await supabase.auth.signOut();
    if (signOutResult.error) {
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

export const authService = {
  sendMagicLink,
  initiateGoogleOAuth,
  handleCallback,
  signOut,
};
