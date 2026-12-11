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
  AUTH_ERROR_CODES,
  DomainConflictError,
  ERROR_DETAIL_CODES,
  ServiceNotConfiguredError,
  ValidationDomainError,
} from "@/lib/errors";
import { sessionService } from "@/services/session.service";
import {
  COMMON_AUTH_QUERY_PARAM,
  COMMON_AUTH_ROUTE,
  COMMON_CHAR,
  COMMON_DEFAULT,
  OAUTH_PROVIDER,
} from "@/types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const KNOWN_OAUTH_ERROR_CODES: ReadonlySet<string> = new Set([
  AUTH_ERROR_CODES.ACCESS_DENIED,
  AUTH_ERROR_CODES.OTP_EXPIRED,
  AUTH_ERROR_CODES.SERVER_ERROR,
  AUTH_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
]);

async function prepareAuthRedirect(
  redirectTo: string | undefined,
  origin: string,
): Promise<{
  supabase: Awaited<ReturnType<typeof sessionService.getClient>>;
  callbackUrl: string;
}> {
  const supabase = await sessionService.getClient();
  const safeNext = sanitizeRedirectPath(redirectTo, DEFAULT_AUTH_REDIRECT);
  const callbackUrl = new URL(COMMON_AUTH_ROUTE.CALLBACK, origin);
  callbackUrl.searchParams.set(COMMON_AUTH_QUERY_PARAM.NEXT, safeNext);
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
    throw new ServiceNotConfiguredError({
      code: ERROR_DETAIL_CODES.SUPABASE_UNCONFIGURED,
    });
  }

  const email = (request.email ?? "").trim();
  if (!email || !EMAIL_PATTERN.test(email)) {
    throw new ValidationDomainError({ code: ERROR_DETAIL_CODES.INVALID_EMAIL });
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
    throw new ValidationDomainError({
      code: ERROR_DETAIL_CODES.MAGIC_LINK_FAILED,
    });
  }

  return { sent: true };
}

async function initiateGoogleOAuth(
  request: GoogleOAuthRequest,
  origin: string,
): Promise<GoogleOAuthOutput> {
  if (!hasSupabaseEnv()) {
    throw new ServiceNotConfiguredError({
      code: ERROR_DETAIL_CODES.SUPABASE_UNCONFIGURED,
    });
  }

  const { supabase, callbackUrl } = await prepareAuthRedirect(
    request.redirectTo,
    origin,
  );

  const oauthResult = await supabase.auth.signInWithOAuth({
    provider: OAUTH_PROVIDER.GOOGLE,
    options: {
      redirectTo: callbackUrl,
    },
  });

  if (oauthResult.error || !oauthResult.data?.url) {
    throw new DomainConflictError({ code: ERROR_DETAIL_CODES.OAUTH_FAILED });
  }

  return { url: oauthResult.data.url };
}

async function handleCallback(
  request: AuthCallbackRequest,
): Promise<AuthCallbackOutput> {
  const nextPath = sanitizeRedirectPath(request.next, DEFAULT_AUTH_REDIRECT);

  if (request.oauthError || !request.code) {
    const loginUrl = new URL(COMMON_AUTH_ROUTE.LOGIN, request.origin);
    const oauthCode = (request.oauthError ?? "").trim().toLowerCase();
    const safeErrorCode = KNOWN_OAUTH_ERROR_CODES.has(oauthCode)
      ? oauthCode
      : AUTH_ERROR_CODES.AUTH_FAILED;
    loginUrl.searchParams.set(COMMON_AUTH_QUERY_PARAM.ERROR, safeErrorCode);
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set(COMMON_AUTH_QUERY_PARAM.NEXT, nextPath);
    }
    return { redirectUrl: loginUrl.toString() };
  }

  if (!hasSupabaseEnv()) {
    const loginUrl = new URL(COMMON_AUTH_ROUTE.LOGIN, request.origin);
    loginUrl.searchParams.set(
      COMMON_AUTH_QUERY_PARAM.ERROR,
      AUTH_ERROR_CODES.TEMPORARILY_UNAVAILABLE,
    );
    return { redirectUrl: loginUrl.toString() };
  }

  const supabase = await sessionService.getClient();
  const exchangeResult = await supabase.auth.exchangeCodeForSession(
    request.code,
  );

  if (exchangeResult.error) {
    const loginUrl = new URL(COMMON_AUTH_ROUTE.LOGIN, request.origin);
    loginUrl.searchParams.set(
      COMMON_AUTH_QUERY_PARAM.ERROR,
      AUTH_ERROR_CODES.OTP_EXPIRED,
    );
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set(COMMON_AUTH_QUERY_PARAM.NEXT, nextPath);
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
    const fallbackName =
      user.email.split(COMMON_CHAR.AT)[0] || COMMON_DEFAULT.USER_FULL_NAME;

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

  const redirectTarget = sanitizeRedirectPath(
    request.redirectTo,
    COMMON_AUTH_ROUTE.LOGIN,
  );
  const finalTarget =
    redirectTarget === COMMON_AUTH_ROUTE.DASHBOARD && !request.redirectTo
      ? COMMON_AUTH_ROUTE.LOGIN
      : redirectTarget;

  return {
    redirectUrl: new URL(finalTarget, request.origin).toString(),
    clearSupabaseCookies: signOutFailed,
  };
}

const DEFAULT_DEMO_EMAIL = "demo@ledgersplit.test";
const DEFAULT_DEMO_PASSWORD = "LedgerSplitDemo!2026";

async function devDemoLogin(request: {
  next?: string | null;
  origin: string;
}): Promise<AuthCallbackOutput> {
  if (
    process.env.NODE_ENV === "production" ||
    process.env.LEDGERSPLIT_DEMO_MODE !== "true"
  ) {
    throw new DomainConflictError({ code: ERROR_DETAIL_CODES.FORBIDDEN });
  }

  if (!hasSupabaseEnv()) {
    throw new ServiceNotConfiguredError({
      code: ERROR_DETAIL_CODES.SUPABASE_UNCONFIGURED,
    });
  }

  const email = process.env.DEMO_USER_EMAIL || DEFAULT_DEMO_EMAIL;
  const password = process.env.DEMO_USER_PASSWORD || DEFAULT_DEMO_PASSWORD;
  const supabase = await sessionService.getClient();
  const signInResult = await supabase.auth.signInWithPassword({
    email,
    password,
  });

  if (signInResult.error || !signInResult.data?.user) {
    throw new DomainConflictError({
      code: ERROR_DETAIL_CODES.OAUTH_FAILED,
      cause: signInResult.error?.message,
    });
  }

  const user = signInResult.data.user;
  const metadata = user.user_metadata as Record<string, unknown> | undefined;
  const metaFullName =
    typeof metadata?.full_name === "string" ? metadata.full_name.trim() : "";
  const metaName =
    typeof metadata?.name === "string" ? metadata.name.trim() : "";
  const fallbackName =
    (user.email ?? email).split(COMMON_CHAR.AT)[0] ||
    COMMON_DEFAULT.USER_FULL_NAME;

  const nextPath = sanitizeRedirectPath(request.next, DEFAULT_AUTH_REDIRECT);

  return {
    redirectUrl: new URL(nextPath, request.origin).toString(),
    userId: user.id,
    userProfile: {
      id: user.id,
      email: user.email ?? email,
      fullName: metaFullName || metaName || fallbackName,
    },
  };
}

export const authService = {
  sendMagicLink,
  initiateGoogleOAuth,
  handleCallback,
  signOut,
  devDemoLogin,
};
