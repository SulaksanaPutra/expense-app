import type { FxRateCacheOutput } from "@/dto/fx";

const FX_CACHE_MAX_ENTRIES = 500;

export type FxInFlightResult = Pick<FxRateCacheOutput, "rate" | "isFallback">;

const fxCache = new Map<string, FxRateCacheOutput>();
const fxInFlight = new Map<string, Promise<FxInFlightResult>>();

export function getFxCache(key: string): FxRateCacheOutput | undefined {
  return fxCache.get(key);
}

export function setFxCache(key: string, entry: FxRateCacheOutput): void {
  if (fxCache.size >= FX_CACHE_MAX_ENTRIES && !fxCache.has(key)) {
    const oldestKey = fxCache.keys().next().value;
    if (oldestKey !== undefined) {
      fxCache.delete(oldestKey);
    }
  }
  fxCache.set(key, entry);
}

export function getFxInFlight(
  key: string,
): Promise<FxInFlightResult> | undefined {
  return fxInFlight.get(key);
}

export function setFxInFlight(
  key: string,
  promise: Promise<FxInFlightResult>,
): void {
  fxInFlight.set(key, promise);
}

export function deleteFxInFlight(key: string): void {
  fxInFlight.delete(key);
}

export function clearCacheForTests(): void {
  fxCache.clear();
  fxInFlight.clear();
}
