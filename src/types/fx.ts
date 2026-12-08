export type FxRateSource = "API" | "FALLBACK" | "CACHE";

export interface FxRate {
  pair: string;
  from: string;
  to: string;
  rate: number;
  isFallback: boolean;
  expiresAt: number;
}
