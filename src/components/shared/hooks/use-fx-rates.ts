"use client";

import { fxKeys } from "@/utils/query-keys";
import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import type { GetFxRateResponse } from "@/dto/fx";
import { fetchJsonOrNull } from "@/utils/http";
import { DEFAULT_USD_PER_UNIT } from "@/utils/money";
import { ALL_GROUPS_VALUE } from "@/utils/url-state";

const FX_RATE_STALE_TIME_MS = 5 * 60 * 1000;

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
  const isForeign = fromCurrency !== toCurrency;
  const canFetch = enabled && isForeign && typeof fetch === "function";

  const { data, isLoading } = useQuery<{
    rate: number;
    source: "live" | "fallback";
  }>({
    queryKey: fxKeys.pair(fromCurrency, toCurrency),
    enabled: canFetch,
    staleTime: (query) =>
      query.state.data?.source === "fallback" ? 0 : FX_RATE_STALE_TIME_MS,
    queryFn: async ({ signal }) => {
      try {
        const payload = await fetchJsonOrNull<Partial<GetFxRateResponse>>(
          `/api/fx?from=${encodeURIComponent(fromCurrency)}&to=${encodeURIComponent(toCurrency)}`,
          signal,
        );
        const rawRate = payload?.data?.rate;
        if (
          typeof rawRate === "number" &&
          Number.isFinite(rawRate) &&
          rawRate > 0
        ) {
          return {
            rate: rawRate,
            source: payload?.data?.isFallback ? "fallback" : "live",
          };
        }
        return {
          rate: getFallbackFxRate(fromCurrency, toCurrency),
          source: "fallback",
        };
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          throw err;
        }
        console.warn("[useFxRate] Falling back to static FX rate:", err);
        return {
          rate: getFallbackFxRate(fromCurrency, toCurrency),
          source: "fallback",
        };
      }
    },
  });

  const rate = data?.rate ?? getFallbackFxRate(fromCurrency, toCurrency);
  const source: "live" | "fallback" = isForeign
    ? (data?.source ?? "fallback")
    : "live";

  return {
    rate,
    source,
    isFallback: source === "fallback",
    isLoading: canFetch && isLoading,
  };
}

export function useDashboardFxRates(
  activeGroupId: string,
  effectiveDisplayCurrency: string,
  effectiveGroups: { baseCurrency: string }[],
  initialFxRates?: Readonly<Record<string, number>>,
): Record<string, number> | undefined {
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

  const [initialCurrency] = React.useState(() => effectiveDisplayCurrency);
  const seededInitialData = React.useMemo<
    Record<string, number> | undefined
  >(() => {
    if (
      !foreignCurrenciesKey ||
      !initialFxRates ||
      effectiveDisplayCurrency !== initialCurrency
    ) {
      return undefined;
    }
    const needed = foreignCurrenciesKey.split(",").filter(Boolean);
    const seeded: Record<string, number> = {};
    for (const code of needed) {
      const rate = initialFxRates[code];
      if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
        seeded[code] = rate;
      }
    }
    return needed.length > 0 && Object.keys(seeded).length === needed.length
      ? seeded
      : undefined;
  }, [
    effectiveDisplayCurrency,
    foreignCurrenciesKey,
    initialCurrency,
    initialFxRates,
  ]);

  const canFetch = Boolean(foreignCurrenciesKey) && typeof fetch === "function";

  const { data } = useQuery<Record<string, number> | null>({
    queryKey: fxKeys.dashboardBatch(
      effectiveDisplayCurrency,
      foreignCurrenciesKey,
    ),
    enabled: canFetch,
    staleTime: FX_RATE_STALE_TIME_MS,
    initialData: seededInitialData,
    initialDataUpdatedAt: seededInitialData ? 0 : undefined,
    queryFn: async ({ signal }) => {
      const currenciesToFetch = foreignCurrenciesKey.split(",").filter(Boolean);
      const nextRates: Record<string, number> = {};
      await Promise.all(
        currenciesToFetch.map(async (fromCurrency) => {
          try {
            const payload = await fetchJsonOrNull<Partial<GetFxRateResponse>>(
              `/api/fx?from=${encodeURIComponent(fromCurrency)}&to=${encodeURIComponent(effectiveDisplayCurrency)}`,
              signal,
            );
            if (!payload) return;
            const rate = payload.data?.rate;
            if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) {
              nextRates[fromCurrency] = rate;
            }
          } catch (err) {
            if (!(err instanceof DOMException && err.name === "AbortError")) {
              console.warn(
                "[useDashboardFxRates] FX fetch failed:",
                fromCurrency,
                err,
              );
            }
          }
        }),
      );
      return Object.keys(nextRates).length > 0 ? nextRates : null;
    },
  });

  return foreignCurrenciesKey ? (data ?? undefined) : undefined;
}
