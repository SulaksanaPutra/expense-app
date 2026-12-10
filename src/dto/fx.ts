import { createTransformer } from "@/lib/transform";
import type { ApiResponse } from "./common";

export const FX_RATE_SOURCE = {
  API: "API",
  FALLBACK: "FALLBACK",
  CACHE: "CACHE",
} as const;

export interface FxRateCacheOutput {
  pair: string;
  from: string;
  to: string;
  rate: number;
  isFallback: boolean;
  expiresAt: number;
}

export interface GetFxRateRequest {
  from: string;
  to: string;
}

export interface GetFxRateOutput {
  from: string;
  to: string;
  rate: number;
  source: (typeof FX_RATE_SOURCE)[keyof typeof FX_RATE_SOURCE];
  isFallback: boolean;
}

export interface FxRateResource {
  from: string;
  to: string;
  rate: number;
  source: (typeof FX_RATE_SOURCE)[keyof typeof FX_RATE_SOURCE];
  isFallback: boolean;
}

export const FxRateResource = createTransformer<
  GetFxRateOutput,
  FxRateResource
>("FxRateResource", {
  from: "from",
  to: "to",
  rate: "rate",
  source: "source",
  isFallback: "isFallback",
});

export type GetFxRateResponse = ApiResponse<FxRateResource>;
