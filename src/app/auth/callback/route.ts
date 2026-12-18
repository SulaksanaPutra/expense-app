import { NextResponse, type NextRequest } from "next/server";
import { authController } from "@/controllers/auth.controller";
import {
  DEFAULT_AUTH_REDIRECT,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const oauthError = requestUrl.searchParams.get("error");
  const rawNext =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");
  const next = rawNext
    ? sanitizeRedirectPath(rawNext, DEFAULT_AUTH_REDIRECT)
    : null;

  try {
    const result = await authController.handleCallback({
      code,
      oauthError,
      next,
      origin: requestUrl.origin,
    });

    const parsedTarget = new URL(result.redirectUrl, requestUrl.origin);
    const safeLocation =
      parsedTarget.origin === requestUrl.origin
        ? parsedTarget.toString()
        : new URL("/login", requestUrl.origin).toString();
    return new NextResponse(null, {
      status: 307,
      headers: { Location: safeLocation },
    });
  } catch (err) {
    const fallbackUrl = new URL("/login", requestUrl.origin);
    const message =
      err instanceof Error && err.message
        ? err.message
        : "Authentication callback failed.";
    fallbackUrl.searchParams.set("error", message);
    return NextResponse.redirect(fallbackUrl);
  }
}
