import * as Sentry from "@sentry/nextjs";
import { QueryTimeoutError } from "@/lib/errors";
import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";

export const MAX_IN_MEMORY_BUCKETS = 10_000;
const RATE_LIMIT_RPC_TIMEOUT_MS = 1000;

type RateLimitFallbackReason =
  | "rpc_error"
  | "invalid_rpc_payload"
  | "rpc_timeout"
  | "rpc_exception";

const inMemoryBuckets = new Map<string, number[]>();

export function clearInMemoryRateLimits(): void {
  inMemoryBuckets.clear();
}

export function resetInMemoryRateLimitsForTests(): void {
  inMemoryBuckets.clear();
}

function touchInMemoryBucket(key: string, timestamps: number[]): void {
  inMemoryBuckets.delete(key);
  inMemoryBuckets.set(key, timestamps);
}

function reportMemoryFallback(
  key: string,
  reason: RateLimitFallbackReason,
  err?: unknown,
): void {
  const bucket = key.split(":")[0] || key;
  if (err !== undefined) {
    console.warn("[rate-limit] RPC fallback", err);
  } else {
    console.warn("[rate-limit] RPC fallback", reason);
  }
  Sentry.captureMessage("rate_limit_memory_fallback", {
    level: "warning",
    extra: {
      bucket,
      reason,
    },
  });
}

export async function checkRateLimit(params: {
  key: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
  backend?: "supabase" | "memory";
}): Promise<{
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  backend: "supabase" | "memory";
  degraded: boolean;
}> {
  const { key, limit, windowSeconds, nowMs, backend = "supabase" } = params;
  const normalizedKey = key.trim().toLowerCase();
  const safeLimit = Number.isFinite(limit) ? Math.max(1, Math.trunc(limit)) : 1;
  const safeWindowSeconds = Number.isFinite(windowSeconds)
    ? Math.max(1, Math.trunc(windowSeconds))
    : 1;
  const hasCustomNowMs = typeof nowMs === "number" && Number.isFinite(nowMs);
  let degraded = false;

  if (
    backend !== "memory" &&
    !hasCustomNowMs &&
    hasSupabaseAdminEnv() &&
    process.env.NODE_ENV !== "test"
  ) {
    try {
      const admin = createAdminClient() as unknown as {
        rpc: (
          fn: "consume_rate_limit",
          args: {
            p_bucket_key: string;
            p_limit: number;
            p_window_seconds: number;
          },
        ) => Promise<{
          data:
            | Array<{
                allowed: boolean;
                remaining: number;
                retry_after_seconds: number;
              }>
            | {
                allowed: boolean;
                remaining: number;
                retry_after_seconds: number;
              }
            | null;
          error: unknown;
        }>;
      };
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () =>
            reject(new QueryTimeoutError({ code: "RATE_LIMIT_RPC_TIMEOUT" })),
          RATE_LIMIT_RPC_TIMEOUT_MS,
        );
      });

      const { data, error } = await Promise.race([
        admin.rpc("consume_rate_limit", {
          p_bucket_key: normalizedKey,
          p_limit: safeLimit,
          p_window_seconds: safeWindowSeconds,
        }),
        timeoutPromise,
      ]).finally(() => {
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
        }
      });

      if (error) {
        degraded = true;
        reportMemoryFallback(normalizedKey, "rpc_error", error);
      } else if (data) {
        const row = Array.isArray(data) ? data[0] : data;
        if (
          row &&
          typeof row.allowed === "boolean" &&
          typeof row.remaining === "number" &&
          typeof row.retry_after_seconds === "number"
        ) {
          return {
            allowed: row.allowed,
            remaining: row.remaining,
            retryAfterSeconds: row.retry_after_seconds,
            backend: "supabase",
            degraded: false,
          };
        }
        degraded = true;
        reportMemoryFallback(normalizedKey, "invalid_rpc_payload");
      } else {
        degraded = true;
        reportMemoryFallback(normalizedKey, "invalid_rpc_payload");
      }
    } catch (err) {
      degraded = true;
      const reason: RateLimitFallbackReason =
        err instanceof QueryTimeoutError ? "rpc_timeout" : "rpc_exception";
      reportMemoryFallback(normalizedKey, reason, err);
    }
  }

  const now =
    typeof nowMs === "number" && Number.isFinite(nowMs) ? nowMs : Date.now();
  const windowMs = safeWindowSeconds * 1000;
  const windowStart = now - windowMs;

  if (
    !inMemoryBuckets.has(normalizedKey) &&
    inMemoryBuckets.size >= MAX_IN_MEMORY_BUCKETS
  ) {
    const oldestKey = inMemoryBuckets.keys().next().value;
    if (oldestKey !== undefined) {
      inMemoryBuckets.delete(oldestKey);
    }
  }

  const recent = (inMemoryBuckets.get(normalizedKey) ?? []).filter(
    (ts) => ts > windowStart,
  );

  if (recent.length >= safeLimit) {
    touchInMemoryBucket(normalizedKey, recent);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((recent[0] + windowMs - now) / 1000),
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      backend: "memory",
      degraded,
    };
  }

  recent.push(now);
  touchInMemoryBucket(normalizedKey, recent);
  return {
    allowed: true,
    remaining: Math.max(0, safeLimit - recent.length),
    retryAfterSeconds: 0,
    backend: "memory",
    degraded,
  };
}
