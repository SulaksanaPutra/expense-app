import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import {
  DEFAULT_AUTH_REDIRECT,
  resolveRedirectParam,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import { createInMemorySupabaseClient, isE2EMockSupabaseEnabled } from "./mock";

const PROTECTED_ROUTE_PREFIXES = [
  "/dashboard",
  "/expenses",
  "/split-groups",
  "/settings",
] as const;

function applyResponseCookies(
  source: NextResponse,
  target: NextResponse,
): NextResponse {
  source.cookies.getAll().forEach((cookie) => {
    target.cookies.set(cookie);
  });
  return target;
}

export async function updateSession(
  request: NextRequest,
): Promise<NextResponse> {
  let supabaseResponse = NextResponse.next({
    request,
  });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const { pathname, search } = request.nextUrl;

  if (pathname === "/api/health" || pathname === "/api/ready") {
    return supabaseResponse;
  }

  const isProtected = PROTECTED_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  const useMock = isE2EMockSupabaseEnabled();

  if (!useMock && (!supabaseUrl || !supabaseAnonKey)) {
    if (isProtected) {
      const loginUrl = new URL("/login", request.url);
      const safeTarget = sanitizeRedirectPath(`${pathname}${search}`, "");
      if (safeTarget) {
        loginUrl.searchParams.set("next", safeTarget);
      }
      return NextResponse.redirect(loginUrl);
    }
    return supabaseResponse;
  }

  const supabase = useMock
    ? createInMemorySupabaseClient({
        get(name) {
          return request.cookies.get(name)?.value;
        },
        set(name, value, options) {
          supabaseResponse.cookies.set(name, value, options as never);
        },
      })
    : createServerClient<Database>(supabaseUrl!, supabaseAnonKey!, {
        cookies: {
          getAll() {
            return request.cookies.getAll();
          },
          setAll(cookiesToSet) {
            cookiesToSet.forEach(({ name, value }) =>
              request.cookies.set(name, value),
            );
            supabaseResponse = NextResponse.next({
              request,
            });
            cookiesToSet.forEach(({ name, value, options }) =>
              supabaseResponse.cookies.set(name, value, options),
            );
          },
        },
      });

  let user: Awaited<ReturnType<typeof supabase.auth.getUser>>["data"]["user"] =
    null;
  try {
    const { data } = await supabase.auth.getUser();
    user = data?.user ?? null;
  } catch (err) {
    console.warn("[supabase/middleware] Auth lookup failed:", err);
    user = null;
  }

  if (!user && isProtected) {
    const loginUrl = new URL("/login", request.url);
    const safeTarget = sanitizeRedirectPath(`${pathname}${search}`, "");
    if (safeTarget) {
      loginUrl.searchParams.set("next", safeTarget);
    }
    const loginRedirect = NextResponse.redirect(loginUrl);
    return applyResponseCookies(supabaseResponse, loginRedirect);
  }

  if (user && pathname === "/login") {
    const targetPath = resolveRedirectParam(
      request.nextUrl.searchParams,
      DEFAULT_AUTH_REDIRECT,
    );
    const appRedirect = NextResponse.redirect(
      new URL(targetPath, request.url),
    );
    return applyResponseCookies(supabaseResponse, appRedirect);
  }

  return supabaseResponse;
}
