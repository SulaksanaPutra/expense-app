import { NextResponse, type NextRequest } from "next/server";
import { handleAuthCallbackController } from "@/controllers/auth.controller";

export async function GET(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const oauthError = requestUrl.searchParams.get("error");
  const next =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");

  const result = await handleAuthCallbackController({
    code,
    oauthError,
    next,
    origin: requestUrl.origin,
  });

  if (!result.ok) {
    const fallbackUrl = new URL("/login", requestUrl.origin);
    fallbackUrl.searchParams.set("error", result.error);
    return NextResponse.redirect(fallbackUrl);
  }

  return NextResponse.redirect(new URL(result.data.redirectUrl));
}
