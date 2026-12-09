import type { GetFxRateOutput, GetFxRateRequest } from "@/dto/fx";
import { getFallbackFxRate, isValidCurrencyCode } from "@/lib/currency";
import { ValidationDomainError } from "@/lib/errors";
import { FX_RATE_SOURCE, type FxRate } from "@/types";

const FX_CACHE_TTL_MS = 5 * 60 * 1000;
const FX_FALLBACK_CACHE_TTL_MS = 20_000;
const FX_CACHE_MAX_ENTRIES = 500;

const fxCache = new Map<string, FxRate>();
const fxInFlight = new Map<
  string,
  Promise<Pick<FxRate, "rate" | "isFallback">>
>();

function clearCacheForTests(): void {
  fxCache.clear();
  fxInFlight.clear();
}

function setFxCache(key: string, entry: FxRate): void {
  if (fxCache.size >= FX_CACHE_MAX_ENTRIES && !fxCache.has(key)) {
    const oldestKey = fxCache.keys().next().value;
    if (oldestKey !== undefined) {
      fxCache.delete(oldestKey);
    }
  }
  fxCache.set(key, entry);
}

async function getRate(request: GetFxRateRequest): Promise<GetFxRateOutput> {
  const from = (request.from ?? "USD").trim().toUpperCase();
  const to = (request.to ?? "USD").trim().toUpperCase();

  if (!isValidCurrencyCode(from) || !isValidCurrencyCode(to)) {
    throw new ValidationDomainError({ code: "INVALID_CURRENCY" });
  }

  if (from === to) {
    return {
      from,
      to,
      rate: 1,
      source: FX_RATE_SOURCE.API,
      isFallback: false,
    };
  }

  const cacheKey = `${from}:${to}`;
  const now = Date.now();
  const cached = fxCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    return {
      from,
      to,
      rate: cached.rate,
      source: cached.isFallback
        ? FX_RATE_SOURCE.FALLBACK
        : FX_RATE_SOURCE.CACHE,
      isFallback: cached.isFallback,
    };
  }

  let pending = fxInFlight.get(cacheKey);
  if (!pending) {
    pending = (async (): Promise<Pick<FxRate, "rate" | "isFallback">> => {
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
            const result: Pick<FxRate, "rate" | "isFallback"> = {
              rate: Number(liveRate.toFixed(6)),
              isFallback: false,
            };
            setFxCache(cacheKey, {
              pair: cacheKey,
              from,
              to,
              ...result,
              expiresAt: Date.now() + FX_CACHE_TTL_MS,
            });
            return result;
          }
        } else if (response.body) {
          try {
            await response.body.cancel();
          } catch (cancelErr) {
            console.warn(
              "fxService.cancelBodyFailed",
              cancelErr instanceof Error
                ? cancelErr.message
                : String(cancelErr),
            );
          }
        }
      } catch (err) {
        console.warn(
          "fxService.fetchFailed",
          err instanceof Error ? err.message : String(err),
        );
      } finally {
        clearTimeout(timer);
      }

      const fallbackResult: Pick<FxRate, "rate" | "isFallback"> = {
        rate: getFallbackFxRate(from, to),
        isFallback: true,
      };
      setFxCache(cacheKey, {
        pair: cacheKey,
        from,
        to,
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
    from,
    to,
    rate: resolved.rate,
    source: resolved.isFallback ? FX_RATE_SOURCE.FALLBACK : FX_RATE_SOURCE.API,
    isFallback: resolved.isFallback,
  };
}

export const fxService = {
  getRate,
  clearCacheForTests,
};
