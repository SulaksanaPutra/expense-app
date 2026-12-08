import { type NextRequest } from "next/server";
import { errorResponse, okResponse } from "@/lib/api/envelope";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(request: NextRequest) {
  if (!hasSupabaseEnv()) {
    return errorResponse("Supabase environment is not configured.", 503, {
      code: "SUPABASE_UNCONFIGURED",
    });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Invalid JSON request body.", 400, {
      code: "INVALID_JSON",
    });
  }

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return errorResponse("Invalid JSON request body.", 400, {
      code: "INVALID_JSON",
    });
  }

  const record = body as Record<string, unknown>;
  const email = typeof record.email === "string" ? record.email.trim() : "";

  if (!email) {
    return errorResponse("Enter your email address.", 400, {
      code: "INVALID_EMAIL",
    });
  }

  if (!EMAIL_PATTERN.test(email)) {
    return errorResponse(
      "Enter an email address in the format you@example.com.",
      400,
      { code: "INVALID_EMAIL" },
    );
  }

  const rawNext = typeof record.next === "string" ? record.next : undefined;
  const safeNext = sanitizeRedirectPath(rawNext, DEFAULT_AUTH_REDIRECT);

  const requestUrl = new URL(request.url);
  const callbackUrl = new URL("/auth/callback", requestUrl.origin);
  callbackUrl.searchParams.set("next", safeNext);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: callbackUrl.toString(),
    },
  });

  if (error) {
    const maybeErr = error as { status?: unknown; code?: unknown; message?: string };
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

    return errorResponse(
      error.message || "Unable to send magic link. Please try again.",
      status,
      { code },
    );
  }

  return okResponse({ sent: true });
}
