import { type NextRequest } from "next/server";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_UNCONFIGURED",
    });
  }

  let rawNext: string | undefined;
  try {
    const text = await request.text();
    if (text.trim().length > 0) {
      const parsed = JSON.parse(text) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return errorResponse("Invalid JSON request body.", 400, {
          code: "INVALID_JSON",
        });
      }
      const candidate = (parsed as Record<string, unknown>).next;
      if (typeof candidate === "string") {
        rawNext = candidate;
      }
    }
  } catch {
    return errorResponse("Invalid JSON request body.", 400, {
      code: "INVALID_JSON",
    });
  }

  const requestUrl = new URL(request.url);
  if (rawNext === undefined) {
    rawNext = requestUrl.searchParams.get("next") ?? undefined;
  }

  const safeNext = sanitizeRedirectPath(rawNext, DEFAULT_AUTH_REDIRECT);
  const callbackUrl = new URL("/auth/callback", requestUrl.origin);
  callbackUrl.searchParams.set("next", safeNext);

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: callbackUrl.toString(),
      skipBrowserRedirect: true,
    },
  });

  if (error || !data?.url) {
    const maybeErr = error as {
      status?: unknown;
      code?: unknown;
      message?: string;
    } | null;
    const status =
      maybeErr &&
      typeof maybeErr.status === "number" &&
      maybeErr.status >= 400 &&
      maybeErr.status < 600
        ? maybeErr.status
        : 400;
    const code =
      maybeErr && typeof maybeErr.code === "string" && maybeErr.code
        ? maybeErr.code
        : "OAUTH_INIT_FAILED";

    return errorResponse(
      error?.message || "Unable to start Google sign-in. Please try again.",
      status,
      { code },
    );
  }

  return okResponse({ redirectUrl: data.url });
}
