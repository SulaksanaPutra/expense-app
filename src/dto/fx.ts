import { createTransformer } from "@/lib/transform";
import type { FxRateSource } from "@/types";
import type { ApiResponse, CurrencyCode } from "./common";

export interface GetFxRateRequest {
  from: CurrencyCode;
  to: CurrencyCode;
}

export interface GetFxRateOutput {
  from: CurrencyCode;
  to: CurrencyCode;
  rate: number;
  source: FxRateSource;
  isFallback: boolean;
}

export interface FxRateResource {
  from: CurrencyCode;
  to: CurrencyCode;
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
