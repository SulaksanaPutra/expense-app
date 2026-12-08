import type { ActionResult } from "@/dto/common";
import type { GetFxRateOutput, GetFxRateRequest } from "@/dto/fx";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { getFallbackFxRate, isValidCurrencyCode } from "@/utils/money";
import { getAuthenticatedUserId } from "./session.service";

const FX_CACHE_TTL_MS = 5 * 60 * 1000;
const FX_FALLBACK_CACHE_TTL_MS = 20_000;
const FX_CACHE_MAX_ENTRIES = 500;

interface FxCacheEntry {
  rate: number;
  isFallback: boolean;
  expiresAt: number;
}

const fxCache = new Map<string, FxCacheEntry>();
const fxInFlight = new Map<
  string,
  Promise<{ rate: number; isFallback: boolean }>
>();

export function clearFxCacheForTests(): void {
  fxCache.clear();
  fxInFlight.clear();
}

function setFxCache(key: string, entry: FxCacheEntry): void {
  if (fxCache.size >= FX_CACHE_MAX_ENTRIES && !fxCache.has(key)) {
    const oldestKey = fxCache.keys().next().value;
    if (oldestKey !== undefined) {
      fxCache.delete(oldestKey);
    }
  }
  fxCache.set(key, entry);
}

export async function getFxRate(
  request: GetFxRateRequest,
): Promise<ActionResult<GetFxRateOutput>> {
  let rateLimitKey = "local-demo";

  if (hasSupabaseEnv()) {
    const userId = await getAuthenticatedUserId();
    if (!userId) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        error: "Authentication required.",
      };
    }
    rateLimitKey = userId;
  }

  const rl = await checkRateLimit({
    key: `fx:${rateLimitKey}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return {
      ok: false,
      status: 429,
      code: "RATE_LIMITED",
      error: "Too many FX rate requests. Please try again shortly.",
      details: { retryAfterSeconds: rl.retryAfterSeconds },
    };
  }

  const from = (request.from ?? "USD").trim().toUpperCase();
  const to = (request.to ?? "USD").trim().toUpperCase();

  if (!isValidCurrencyCode(from) || !isValidCurrencyCode(to)) {
    return {
      ok: false,
      status: 400,
      code: "INVALID_CURRENCY",
      error: "Valid 3-letter ISO-4217 currency codes are required.",
    };
  }

  if (from === to) {
    return {
      ok: true,
      data: {
        from,
        to,
        rate: 1,
        source: "API",
        isFallback: false,
      },
    };
  }

  const cacheKey = `${from}:${to}`;
  const now = Date.now();
  const cached = fxCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return {
      ok: true,
      data: {
        from,
        to,
        rate: cached.rate,
        source: "API",
        isFallback: cached.isFallback,
      },
    };
  }

  let pending = fxInFlight.get(cacheKey);
  if (!pending) {
    pending = (async (): Promise<{ rate: number; isFallback: boolean }> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      try {
        const response = await fetch(
          `https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
          { signal: controller.signal },
        );

        if (response.ok) {
          const data = (await response.json()) as {
            rates?: Record<string, number>;
          };
          const liveRate = data.rates?.[to];
          if (
            typeof liveRate === "number" &&
            Number.isFinite(liveRate) &&
            liveRate > 0
          ) {
            const result = {
              rate: Number(liveRate.toFixed(6)),
              isFallback: false,
            };
            setFxCache(cacheKey, {
              ...result,
              expiresAt: Date.now() + FX_CACHE_TTL_MS,
            });
            return result;
          }
        } else {
          await response.body?.cancel().catch(() => {});
        }
      } catch {
        // Fall back to deterministic reference rate when offline or rate-limited.
      } finally {
        clearTimeout(timer);
      }

      const fallbackResult = {
        rate: getFallbackFxRate(from, to),
        isFallback: true,
      };
      setFxCache(cacheKey, {
        ...fallbackResult,
        expiresAt: Date.now() + FX_FALLBACK_CACHE_TTL_MS,
      });
      return fallbackResult;
    })().finally(() => {
      fxInFlight.delete(cacheKey);
    });

    fxInFlight.set(cacheKey, pending);
  }

  const resolved = await pending;
  return {
    ok: true,
    data: {
      from,
      to,
      rate: resolved.rate,
      source: "API",
      isFallback: resolved.isFallback,
    },
  };
}
