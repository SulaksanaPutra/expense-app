export const FX_RATE_SOURCE = {
  API: "API",
  FALLBACK: "FALLBACK",
  CACHE: "CACHE",
} as const;

export type FxRateSource =
  (typeof FX_RATE_SOURCE)[keyof typeof FX_RATE_SOURCE];

export const FX_CONSTANTS = {
  DEFAULT_CURRENCY: "USD",
  FRANKFURTER_LATEST_URL: "https://api.frankfurter.app/latest",
} as const;

export const FX_QUERY_PARAM = {
  FROM: "from",
  TO: "to",
} as const;

export const FX_ERROR_CODES = {
  INVALID_CURRENCY: "INVALID_CURRENCY",
} as const;

export const FX_LOG_EVENTS = {
  CANCEL_BODY_FAILED: "fxService.cancelBodyFailed",
  FETCH_FAILED: "fxService.fetchFailed",
} as const;
