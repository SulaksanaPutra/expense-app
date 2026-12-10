export const FX_RATE_SOURCE = {
  API: "API",
  FALLBACK: "FALLBACK",
  CACHE: "CACHE",
} as const;

export type FxRateSource =
  (typeof FX_RATE_SOURCE)[keyof typeof FX_RATE_SOURCE];
