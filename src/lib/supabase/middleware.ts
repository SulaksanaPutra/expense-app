import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import type { Database } from "@/types/database";
import {
  DEFAULT_AUTH_REDIRECT,
  resolveRedirectParam,
  sanitizeRedirectPath,
} from "@/lib/auth/redirects";
import { createInMemorySupabaseClient, isE2EMockSupabaseEnabled } from "./mock";

export const VERIFIED_USER_HEADER = "x-internal-verified-user-id";
export const VERIFIED_USER_SIG_HEADER = "x-internal-verified-user-sig";
const VERIFIED_USER_MAX_AGE_MS = 60_000;
const VERIFIED_USER_MAX_FUTURE_SKEW_MS = 5_000;
const SECRET_SYMBOL = Symbol.for("ledgersplit.internalAuthHeaderSecret");

function getInternalAuthHeaderSecret(): string {
  const configured =
    process.env.INTERNAL_AUTH_HEADER_SECRET?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (configured) {
    return configured;
  }
  const store = globalThis as Record<symbol, string | undefined>;
  if (!store[SECRET_SYMBOL]) {
    store[SECRET_SYMBOL] = randomBytes(32).toString("base64url");
  }
  return store[SECRET_SYMBOL];
}

function signVerifiedUserPayload(
  userId: string,
  nowMs = Date.now(),
): { payload: string; signature: string } {
  const payload = `${userId}.${nowMs}`;
  const signature = createHmac("sha256", getInternalAuthHeaderSecret())
    .update(payload)
    .digest("base64url");
  return { payload, signature };
}

export function verifyVerifiedUserHeaders(
  payload: string | null,
  signature: string | null,
  nowMs = Date.now(),
): string | null {
  if (!payload || !signature) {
    return null;
  }
  const separatorIndex = payload.lastIndexOf(".");
  if (separatorIndex <= 0 || separatorIndex === payload.length - 1) {
    return null;
  }
  const userId = payload.slice(0, separatorIndex);
  const tsRaw = payload.slice(separatorIndex + 1);
  if (!userId.trim() || userId.length > 128 || !/^\d+$/.test(tsRaw)) {
    return null;
  }
  const issuedAtMs = Number(tsRaw);
  if (!Number.isSafeInteger(issuedAtMs)) {
    return null;
  }
  const ageMs = nowMs - issuedAtMs;
  if (ageMs < -VERIFIED_USER_MAX_FUTURE_SKEW_MS || ageMs > VERIFIED_USER_MAX_AGE_MS) {
    return null;
  }
  const expectedSig = createHmac("sha256", getInternalAuthHeaderSecret())
    .update(payload)
    .digest();
  const actualSig = Buffer.from(signature, "base64url");
  if (
    actualSig.length !== expectedSig.length ||
    actualSig.toString("base64url") !== signature ||
    !timingSafeEqual(actualSig, expectedSig)
  ) {
    return null;
  }
  return userId;
}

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
  // Always strip untrusted inbound internal auth headers to prevent spoofing.
  request.headers.delete(VERIFIED_USER_HEADER);
  request.headers.delete(VERIFIED_USER_SIG_HEADER);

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
    const appRedirect = NextResponse.redirect(new URL(targetPath, request.url));
    return applyResponseCookies(supabaseResponse, appRedirect);
  }

  if (user?.id) {
    const requestHeaders = new Headers(request.headers);
    const { payload, signature } = signVerifiedUserPayload(user.id);
    requestHeaders.set(VERIFIED_USER_HEADER, payload);
    requestHeaders.set(VERIFIED_USER_SIG_HEADER, signature);
    const verifiedResponse = NextResponse.next({
      request: { headers: requestHeaders },
    });
    return applyResponseCookies(supabaseResponse, verifiedResponse);
  }

  return supabaseResponse;
}
