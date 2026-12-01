import { NextResponse, type NextRequest } from "next/server";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { sanitizeRedirectPath } from "@/lib/auth/redirects";
import { createClient } from "@/lib/supabase/server";

export async function POST(request: NextRequest) {
  let signOutFailed = false;

  if (hasSupabaseEnv()) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.signOut();
      if (error) {
        signOutFailed = true;
      }
    } catch {
      signOutFailed = true;
    }
  } else {
    signOutFailed = true;
  }

  const requestUrl = new URL(request.url);
  const rawNext =
    requestUrl.searchParams.get("next") ??
    requestUrl.searchParams.get("redirect");
  const redirectTarget = sanitizeRedirectPath(rawNext, "/login");

  const finalTarget =
    redirectTarget === "/dashboard" && !rawNext ? "/login" : redirectTarget;

  const response = NextResponse.redirect(
    new URL(finalTarget, requestUrl.origin),
    { status: 303 },
  );

  if (signOutFailed) {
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
