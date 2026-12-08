import { NextResponse, type NextRequest } from "next/server";
import { handleAuthCallbackController } from "@/controllers/auth.controller";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const oauthError = requestUrl.searchParams.get("error");
  const next =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");

  try {
    const result = await handleAuthCallbackController({
      code,
      oauthError,
      next,
      origin: requestUrl.origin,
    });

    return NextResponse.redirect(new URL(result.redirectUrl));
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
