import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import {
  DEFAULT_AUTH_REDIRECT,
  resolveRedirectParam,
} from "@/lib/auth/redirects";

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

function resolveSafeOAuthError(oauthError: string | null): string {
  const code = (oauthError ?? "").trim().toLowerCase();
  return SAFE_OAUTH_ERROR_MESSAGES[code] ?? GENERIC_AUTH_ERROR_MESSAGE;
}

export async function GET(request: NextRequest) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const oauthError = requestUrl.searchParams.get("error");
  const nextPath = resolveRedirectParam(
    requestUrl.searchParams,
    DEFAULT_AUTH_REDIRECT,
  );

  if (oauthError || !code) {
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set("error", resolveSafeOAuthError(oauthError));
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set("next", nextPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.exchangeCodeForSession(code);

  if (error) {
    const loginUrl = new URL("/login", requestUrl.origin);
    loginUrl.searchParams.set(
      "error",
      "Your sign-in link is invalid or has expired. Please request a new one.",
    );
    if (nextPath !== DEFAULT_AUTH_REDIRECT) {
      loginUrl.searchParams.set("next", nextPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  // Ensure a corresponding public.users profile row exists for RLS and foreign keys.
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

      const { error: upsertError } = await supabase.from("users").upsert(
        {
          id: user.id,
          email: user.email,
          full_name: metaFullName || metaName || fallbackName,
        },
        { onConflict: "id", ignoreDuplicates: true },
      );

      if (upsertError) {
        console.warn(
          "[auth/callback] Failed to sync public.users profile row:",
          upsertError.message,
        );
      }
    } catch (err) {
      console.warn(
        "[auth/callback] Unexpected error syncing public.users profile row:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }

  return NextResponse.redirect(new URL(nextPath, requestUrl.origin));
}
