import fs from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

function resolveWorktreeTurbopackRoot(): string | undefined {
  try {
    const nmPath = path.join(process.cwd(), "node_modules");
    if (fs.lstatSync(nmPath).isSymbolicLink()) {
      return path.dirname(fs.realpathSync(nmPath));
    }
  } catch {
    // Ignore when node_modules is absent or inaccessible
  }
  return undefined;
}

const turbopackRoot = resolveWorktreeTurbopackRoot();
const isDev = process.env.NODE_ENV !== "production";

function resolveLoopbackSupabaseCspOrigins(): {
  httpOrigin: string | null;
  wsOrigin: string | null;
} {
  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!rawUrl) return { httpOrigin: null, wsOrigin: null };
  try {
    const parsed = new URL(rawUrl);
    if (
      parsed.hostname === "127.0.0.1" ||
      parsed.hostname === "localhost" ||
      parsed.hostname === "::1"
    ) {
      const wsProtocol = parsed.protocol === "https:" ? "wss:" : "ws:";
      return {
        httpOrigin: parsed.origin,
        wsOrigin: `${wsProtocol}//${parsed.host}`,
      };
    }
  } catch {
    return { httpOrigin: null, wsOrigin: null };
  }
  return { httpOrigin: null, wsOrigin: null };
}

const localSupabaseCsp = resolveLoopbackSupabaseCspOrigins();
const imgSrcOrigins = [
  "'self'",
  "data:",
  "blob:",
  "https://*.supabase.co",
  "https://*.googleusercontent.com",
  ...(localSupabaseCsp.httpOrigin ? [localSupabaseCsp.httpOrigin] : []),
].join(" ");

const connectSrcOrigins = [
  "'self'",
  ...(isDev ? ["ws:", "wss:"] : []),
  "https://*.supabase.co",
  "wss://*.supabase.co",
  "https://api.frankfurter.app",
  "https://*.ingest.us.sentry.io",
  "https://*.sentry.io",
  ...(localSupabaseCsp.httpOrigin ? [localSupabaseCsp.httpOrigin] : []),
  ...(localSupabaseCsp.wsOrigin ? [localSupabaseCsp.wsOrigin] : []),
].join(" ");

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  isDev
    ? "script-src 'self' 'unsafe-inline' 'unsafe-eval'"
    : "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  `img-src ${imgSrcOrigins}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  `connect-src ${connectSrcOrigins}`,
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join("; ");

const SECURITY_HEADERS = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains; preload",
  },
  { key: "Content-Security-Policy", value: CONTENT_SECURITY_POLICY },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  experimental: {
    // Disable Turbopack persistent dev filesystem cache to prevent stale chunk
    // lists from triggering an infinite "HMR hash mismatch" reload loop across
    // dev server restarts.
    turbopackFileSystemCacheForDev: false,
  },
  ...(turbopackRoot ? { turbopack: { root: turbopackRoot } } : {}),
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: SECURITY_HEADERS,
      },
      {
        source: "/api/(.*)",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, max-age=0",
          },
        ],
      },
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: "bayu-aksana-org",
  project: "ledgersplit",
  silent: !process.env.CI,
});
