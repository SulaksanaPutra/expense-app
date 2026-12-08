"use client";

import * as React from "react";
import type { GetFxRateResponse } from "@/dto/fx";
import { getFallbackFxRate } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

export interface FxGroupCurrencyInfo {
  baseCurrency: string;
}

export interface UseFxRateParams {
  fromCurrency: string;
  toCurrency: string;
  enabled?: boolean;
}

export interface UseFxRateResult {
  rate: number;
  isLoading: boolean;
}

export function useFxRate({
  fromCurrency,
  toCurrency,
  enabled = true,
}: UseFxRateParams): UseFxRateResult {
  const [fxRatesByPair, setFxRatesByPair] = React.useState<
    Record<string, number>
  >({});
  const inFlightFxPairsRef = React.useRef<Set<string>>(new Set());

  const isForeign = fromCurrency !== toCurrency;
  const fxPairKey = `${fromCurrency}->${toCurrency}`;

  React.useEffect(() => {
    if (!enabled || !isForeign || typeof fetch !== "function") return;
    if (fxRatesByPair[fxPairKey] !== undefined) return;
    if (inFlightFxPairsRef.current.has(fxPairKey)) return;

    let cancelled = false;
    inFlightFxPairsRef.current.add(fxPairKey);

    void fetch(
      `/api/fx?from=${encodeURIComponent(fromCurrency)}&to=${encodeURIComponent(toCurrency)}`,
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: Partial<GetFxRateResponse> | null) => {
        if (cancelled) return;
        const rawRate = payload?.data?.rate;
        const rate =
          typeof rawRate === "number" &&
          Number.isFinite(rawRate) &&
          rawRate > 0
            ? rawRate
            : getFallbackFxRate(fromCurrency, toCurrency);
        setFxRatesByPair((prev) => ({
          ...prev,
          [fxPairKey]: rate,
        }));
      })
      .catch((err) => {
        console.warn("[useFxRate] Falling back to static FX rate:", err);
        if (cancelled) return;
        setFxRatesByPair((prev) => ({
          ...prev,
          [fxPairKey]: getFallbackFxRate(fromCurrency, toCurrency),
        }));
      })
      .finally(() => {
        inFlightFxPairsRef.current.delete(fxPairKey);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled, fromCurrency, fxPairKey, fxRatesByPair, isForeign, toCurrency]);

  const isLoading =
    enabled &&
    isForeign &&
    typeof fetch === "function" &&
    fxRatesByPair[fxPairKey] === undefined;

  const rate =
    fxRatesByPair[fxPairKey] ?? getFallbackFxRate(fromCurrency, toCurrency);

  return { rate, isLoading };
}

export function useDashboardFxRates(
  activeGroupId: string,
  effectiveDisplayCurrency: string,
  effectiveGroups: FxGroupCurrencyInfo[],
): Record<string, number> | undefined {
  const [liveFxRatesByTarget, setLiveFxRatesByTarget] = React.useState<
    Record<string, Record<string, number>>
  >({});

  const foreignCurrenciesKey = React.useMemo(() => {
    if (activeGroupId !== ALL_GROUPS_VALUE) return "";
    const foreign = Array.from(
      new Set(
        effectiveGroups
          .map((g) => (g.baseCurrency || "USD").trim().toUpperCase())
          .filter((code) => code !== effectiveDisplayCurrency),
      ),
    ).sort();
    return foreign.join(",");
  }, [activeGroupId, effectiveDisplayCurrency, effectiveGroups]);

  React.useEffect(() => {
    if (!foreignCurrenciesKey) {
      return;
    }
    const currenciesToFetch = foreignCurrenciesKey.split(",").filter(Boolean);
    const controller = new AbortController();

    void (async () => {
      const nextRates: Record<string, number> = {};
      await Promise.all(
        currenciesToFetch.map(async (fromCurrency) => {
          try {
            const res = await fetch(
              `/api/fx?from=${encodeURIComponent(fromCurrency)}&to=${encodeURIComponent(effectiveDisplayCurrency)}`,
              { signal: controller.signal },
            );
            if (!res.ok) return;
            const payload = (await res.json()) as Partial<GetFxRateResponse>;
            const rate = payload.data?.rate;
            if (
              typeof rate === "number" &&
              Number.isFinite(rate) &&
              rate > 0
            ) {
              nextRates[fromCurrency] = rate;
            }
          } catch (err) {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
              console.warn("[useDashboardFxRates] FX fetch failed:", fromCurrency, err);
            }
          }
        }),
      );
      if (!controller.signal.aborted && Object.keys(nextRates).length > 0) {
        setLiveFxRatesByTarget((prev) => ({
          ...prev,
          [effectiveDisplayCurrency]: {
            ...prev[effectiveDisplayCurrency],
            ...nextRates,
          },
        }));
      }
    })();

    return () => {
      controller.abort();
    };
  }, [effectiveDisplayCurrency, foreignCurrenciesKey]);

  return foreignCurrenciesKey
    ? liveFxRatesByTarget[effectiveDisplayCurrency]
    : undefined;
}

export const useFxRates = useDashboardFxRates;
