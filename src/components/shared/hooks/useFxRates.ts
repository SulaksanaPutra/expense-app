"use client";

import * as React from "react";
import type { GetFxRateResponse } from "@/dto/fx";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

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

function getFallbackFxRate(from: string, to: string): number {
  const normFrom = from.trim().toUpperCase();
  const normTo = to.trim().toUpperCase();
  if (normFrom === normTo) return 1;
  const fromUsd = DEFAULT_USD_PER_UNIT[normFrom] ?? 1;
  const toUsd = DEFAULT_USD_PER_UNIT[normTo] ?? 1;
  return Number((fromUsd / toUsd).toFixed(6));
}

export function useFxRate({
  fromCurrency,
  toCurrency,
  enabled = true,
}: {
  fromCurrency: string;
  toCurrency: string;
  enabled?: boolean;
}) {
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
  effectiveGroups: { baseCurrency: string }[],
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
