import { NextResponse, type NextRequest } from "next/server";
import type { ApiErrorResponse } from "@/dto/common";
import type { GetFxRateResponse } from "@/dto/fx";
import { hasSupabaseEnv } from "@/lib/auth/guards";
import { getFallbackFxRate, isValidCurrencyCode } from "@/utils/money";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { createClient } from "@/lib/supabase/server";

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

function setFxCache(key: string, entry: FxCacheEntry) {
  if (fxCache.size >= FX_CACHE_MAX_ENTRIES && !fxCache.has(key)) {
    const oldestKey = fxCache.keys().next().value;
    if (oldestKey !== undefined) {
      fxCache.delete(oldestKey);
    }
  }
  fxCache.set(key, entry);
}

export async function GET(request: NextRequest) {
  let rateLimitKey = "local-demo";

  if (hasSupabaseEnv()) {
    const supabase = await createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json<ApiErrorResponse>(
        { error: "Authentication required." },
        { status: 401 },
      );
    }
    rateLimitKey = user.id;
  }

  const rl = await checkRateLimit({
    key: `fx:${rateLimitKey}`,
    limit: 60,
    windowSeconds: 60,
  });
  if (!rl.allowed) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Too many FX rate requests. Please try again shortly." },
      {
        status: 429,
        headers: { "Retry-After": String(rl.retryAfterSeconds) },
      },
    );
  }

  const from = (request.nextUrl.searchParams.get("from") ?? "USD")
    .trim()
    .toUpperCase();
  const to = (request.nextUrl.searchParams.get("to") ?? "USD")
    .trim()
    .toUpperCase();

  if (!isValidCurrencyCode(from) || !isValidCurrencyCode(to)) {
    return NextResponse.json<ApiErrorResponse>(
      { error: "Valid 3-letter ISO-4217 currency codes are required." },
      { status: 400 },
    );
  }

  if (from === to) {
    return NextResponse.json<GetFxRateResponse>({
      data: {
        from,
        to,
        rate: 1,
        source: "API",
        isFallback: false,
      },
    });
  }

  const cacheKey = `${from}:${to}`;
  const now = Date.now();
  const cached = fxCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return NextResponse.json<GetFxRateResponse>({
      data: {
        from,
        to,
        rate: cached.rate,
        source: "API",
        isFallback: cached.isFallback,
      },
    });
  }

  let pending = fxInFlight.get(cacheKey);
  if (!pending) {
    pending = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);
      try {
        const response = await fetch(
          `https://api.frankfurter.app/latest?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
          {
            signal: controller.signal,
            next: { revalidate: 300 },
          },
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
  return NextResponse.json<GetFxRateResponse>({
    data: {
      from,
      to,
      rate: resolved.rate,
      source: "API",
      isFallback: resolved.isFallback,
    },
  });
}
