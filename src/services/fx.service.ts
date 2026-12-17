import type {
  FxRateCacheOutput,
  GetFxRateOutput,
  GetFxRateRequest,
} from "@/dto/fx";
import { ValidationDomainError } from "@/lib/errors";
import {
  FX_CONSTANTS,
  FX_ERROR_CODES,
  FX_LOG_EVENTS,
  FX_QUERY_PARAM,
  FX_RATE_SOURCE,
} from "@/types/fx";

const FX_CACHE_TTL_MS = 5 * 60 * 1000;
const FX_FALLBACK_CACHE_TTL_MS = 20_000;
const FX_CACHE_MAX_ENTRIES = 500;

const fxRateCache = new Map<string, FxRateCacheOutput>();
const fxInFlightRequests = new Map<
  string,
  Promise<{ rate: number; isFallback: boolean }>
>();

const DEFAULT_USD_PER_UNIT: Record<string, number> = {
  USD: 1,
  EUR: 1.085,
  GBP: 1.27,
  CAD: 0.725,
  AUD: 0.655,
  CHF: 1.135,
  JPY: 0.006667,
  IDR: 0.000063,
  SGD: 0.745,
  THB: 0.029,
  MYR: 0.225,
  KRW: 0.00072,
  INR: 0.0119,
  MXN: 0.05,
};

function writeRateCache(key: string, entry: FxRateCacheOutput): void {
  if (fxRateCache.size >= FX_CACHE_MAX_ENTRIES && !fxRateCache.has(key)) {
    const oldestKey = fxRateCache.keys().next().value;
    if (oldestKey !== undefined) {
      fxRateCache.delete(oldestKey);
    }
  }
  fxRateCache.set(key, entry);
}

async function getRate(request: GetFxRateRequest): Promise<GetFxRateOutput> {
  const from = (request.from ?? FX_CONSTANTS.DEFAULT_CURRENCY)
    .trim()
    .toUpperCase();
  const to = (request.to ?? FX_CONSTANTS.DEFAULT_CURRENCY).trim().toUpperCase();

  if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) {
    throw new ValidationDomainError({ code: FX_ERROR_CODES.INVALID_CURRENCY });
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
  const cached = fxRateCache.get(cacheKey);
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

  let pending = fxInFlightRequests.get(cacheKey);
  if (!pending) {
    pending = (async (): Promise<{ rate: number; isFallback: boolean }> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2000);

      try {
        const requestUrl = new URL(FX_CONSTANTS.FRANKFURTER_LATEST_URL);
        requestUrl.searchParams.set(FX_QUERY_PARAM.FROM, from);
        requestUrl.searchParams.set(FX_QUERY_PARAM.TO, to);
        const response = await fetch(requestUrl.toString(), {
          signal: controller.signal,
        });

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
            writeRateCache(cacheKey, {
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
            process.stderr.write(
              JSON.stringify({
                event: FX_LOG_EVENTS.CANCEL_BODY_FAILED,
                error:
                  cancelErr instanceof Error
                    ? cancelErr.message
                    : String(cancelErr),
              }) + "\n",
            );
          }
        }
      } catch (fetchErr) {
        process.stderr.write(
          JSON.stringify({
            event: FX_LOG_EVENTS.FETCH_FAILED,
            error:
              fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
          }) + "\n",
        );
      } finally {
        clearTimeout(timer);
      }

      const fallbackResult = {
        rate: Number(
          (
            (DEFAULT_USD_PER_UNIT[from] ?? 1) / (DEFAULT_USD_PER_UNIT[to] ?? 1)
          ).toFixed(6),
        ),
        isFallback: true,
      };
      writeRateCache(cacheKey, {
        pair: cacheKey,
        from,
        to,
        ...fallbackResult,
        expiresAt: Date.now() + FX_FALLBACK_CACHE_TTL_MS,
      });
      return fallbackResult;
    })().finally(() => {
      fxInFlightRequests.delete(cacheKey);
    });
    fxInFlightRequests.set(cacheKey, pending);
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
};
