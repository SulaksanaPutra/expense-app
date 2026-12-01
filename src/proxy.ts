import type { NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

const REQUEST_ID_REGEX = /^[a-zA-Z0-9._-]{1,128}$/;
const TRACEPARENT_REGEX = /^00-[0-9a-f]{32}-[0-9a-f]{16}-[0-9a-f]{2}$/;

export async function proxy(request: NextRequest) {
  const start = performance.now();

  const inboundRequestId = request.headers.get("x-request-id");
  const requestId =
    inboundRequestId && REQUEST_ID_REGEX.test(inboundRequestId)
      ? inboundRequestId
      : crypto.randomUUID();

  const inboundTraceparent = request.headers.get("traceparent");
  const traceparent =
    inboundTraceparent && TRACEPARENT_REGEX.test(inboundTraceparent)
      ? inboundTraceparent
      : null;

  const response = await updateSession(request);
  const durationMs = Math.max(0, Math.round(performance.now() - start));

  response.headers.set("X-Request-Id", requestId);
  response.headers.set("Server-Timing", `proxy;dur=${durationMs}`);
  if (traceparent) {
    response.headers.set("Traceparent", traceparent);
  }

  const pathname = request.nextUrl.pathname;
  if (
    pathname === "/api" ||
    pathname.startsWith("/api/") ||
    (response.status >= 300 && response.status < 400)
  ) {
    response.headers.set("Cache-Control", "private, no-store, max-age=0");
  }

  console.info(
    JSON.stringify({
      level: "info",
      event: "http_request",
      timestamp: new Date().toISOString(),
      requestId,
      method: request.method,
      path: pathname,
      status: response.status,
      durationMs,
    }),
  );

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon\\.ico|robots\\.txt|sitemap\\.xml|api/health$|api/ready$|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|woff2?|css|js|map|webmanifest)$).*)",
  ],
};
