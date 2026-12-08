import { NextResponse, type NextRequest } from "next/server";
import { signOutUserController } from "@/controllers/auth.controller";

export async function POST(request: NextRequest): Promise<NextResponse> {
  const requestUrl = new URL(request.url);
  const redirectTo =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");

  const result = await signOutUserController({
    redirectTo,
    origin: requestUrl.origin,
  });

  const redirectUrl = result.ok
    ? result.data.redirectUrl
    : new URL("/login", requestUrl.origin).toString();

  const response = NextResponse.redirect(new URL(redirectUrl), { status: 303 });

  if (result.ok && result.data.clearSupabaseCookies) {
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
