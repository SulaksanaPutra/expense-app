export const FX_RATE_SOURCE = {
  API: "API",
  FALLBACK: "FALLBACK",
  CACHE: "CACHE",
} as const;

export type FxRateSource = (typeof FX_RATE_SOURCE)[keyof typeof FX_RATE_SOURCE];

export interface FxRate {
  pair: string;
  from: string;
  to: string;
  rate: number;
  isFallback: boolean;
  expiresAt: number;
}
