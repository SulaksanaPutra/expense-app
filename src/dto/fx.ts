import { createTransformer } from "@/lib/transform";
import type { FxRateSource } from "@/types/fx";
import type { ApiResponse } from "./common";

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
  source: FxRateSource;
  isFallback: boolean;
}

export interface FxRateResource {
  from: string;
  to: string;
  rate: number;
  source: FxRateSource;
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
