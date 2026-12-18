import { NextResponse, type NextRequest } from "next/server";
import { authController } from "@/controllers/auth.controller";
import { sanitizeRedirectPath } from "@/lib/auth/redirects";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const rawRedirectTo =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");
  const redirectTo = rawRedirectTo
    ? sanitizeRedirectPath(rawRedirectTo, "/login")
    : null;

  let redirectUrl = new URL("/login", requestUrl.origin).toString();
  let clearSupabaseCookies = true;

  try {
    const result = await authController.signOut({
      redirectTo,
      origin: requestUrl.origin,
    });
    redirectUrl = result.redirectUrl;
    clearSupabaseCookies = result.clearSupabaseCookies;
  } catch (err) {
    console.warn("Sign-out failed; clearing cookies", err);
  }

  const response = NextResponse.redirect(new URL(redirectUrl), { status: 303 });

  if (clearSupabaseCookies) {
    for (const cookie of request.cookies.getAll()) {
      if (cookie.name.startsWith("sb-")) {
        response.cookies.set(cookie.name, "", {
          path: "/",
          maxAge: 0,
        });
      }
    }
  }

  return response;
}
