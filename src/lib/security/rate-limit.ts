import { createAdminClient, hasSupabaseAdminEnv } from "@/lib/supabase/admin";

export interface RateLimitParams {
  key: string;
  limit: number;
  windowSeconds: number;
  nowMs?: number;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
  backend: "supabase" | "memory";
}

interface ConsumeRateLimitRow {
  allowed: boolean;
  remaining: number;
  retry_after_seconds: number;
}

type RpcClient = {
  rpc: (
    fn: "consume_rate_limit",
    args: {
      p_bucket_key: string;
      p_limit: number;
      p_window_seconds: number;
    },
  ) => Promise<{
    data: ConsumeRateLimitRow[] | ConsumeRateLimitRow | null;
    error: unknown;
  }>;
};

export const MAX_IN_MEMORY_BUCKETS = 10_000;
const RATE_LIMIT_RPC_TIMEOUT_MS = 1000;

const inMemoryBuckets = new Map<string, number[]>();

export function clearInMemoryRateLimits(): void {
  inMemoryBuckets.clear();
}

export function resetInMemoryRateLimitsForTests(): void {
  inMemoryBuckets.clear();
}

function checkInMemoryRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
  now: number = Date.now(),
): RateLimitResult {
  const safeLimit = Math.max(1, limit);
  const windowMs = Math.max(1, windowSeconds) * 1000;
  const windowStart = now - windowMs;

  if (
    !inMemoryBuckets.has(key) &&
    inMemoryBuckets.size >= MAX_IN_MEMORY_BUCKETS
  ) {
    const oldestKey = inMemoryBuckets.keys().next().value;
    if (oldestKey !== undefined) {
      inMemoryBuckets.delete(oldestKey);
    }
  }

  const recent = (inMemoryBuckets.get(key) ?? []).filter(
    (ts) => ts > windowStart,
  );

  if (recent.length >= safeLimit) {
    inMemoryBuckets.set(key, recent);
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((recent[0] + windowMs - now) / 1000),
    );
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds,
      backend: "memory",
    };
  }

  recent.push(now);
  inMemoryBuckets.set(key, recent);
  return {
    allowed: true,
    remaining: Math.max(0, safeLimit - recent.length),
    retryAfterSeconds: 0,
    backend: "memory",
  };
}

export async function checkRateLimit(
  params: RateLimitParams,
): Promise<RateLimitResult> {
  const { key, limit, windowSeconds, nowMs } = params;
  const safeLimit = Math.max(1, limit);
  const safeWindowSeconds = Math.max(1, windowSeconds);
  const hasCustomNowMs =
    typeof nowMs === "number" && Number.isFinite(nowMs);

  if (
    !hasCustomNowMs &&
    hasSupabaseAdminEnv() &&
    process.env.NODE_ENV !== "test"
  ) {
    try {
      const admin = createAdminClient() as unknown as RpcClient;
      let timeoutId: ReturnType<typeof setTimeout> | undefined;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timeoutId = setTimeout(
          () => reject(new Error("consume_rate_limit RPC timeout")),
          RATE_LIMIT_RPC_TIMEOUT_MS,
        );
      });

      const { data, error } = await Promise.race([
        admin.rpc("consume_rate_limit", {
          p_bucket_key: key,
          p_limit: safeLimit,
          p_window_seconds: safeWindowSeconds,
        }),
        timeoutPromise,
      ]).finally(() => {
        if (timeoutId !== undefined) {
          clearTimeout(timeoutId);
        }
      });

      if (!error && data) {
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
          };
        }
      }
    } catch {
      // Transparently fall back to in-memory sliding window if RPC is unavailable or slow.
    }
  }

  return checkInMemoryRateLimit(
    key,
    safeLimit,
    safeWindowSeconds,
    hasCustomNowMs ? nowMs : Date.now(),
  );
}
