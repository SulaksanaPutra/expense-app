import type { ApiResponse, CurrencyCode } from "./common";

/**
 * FX Rates 6-Tier Domain DTOs
 * Pure type-only module — zero runtime code.
 */

export type FxRateSource = "API" | "FALLBACK" | "CACHE";

// ---------------------------------------------------------------------------
// Tier 1: API Request (Client -> BFF)
// ---------------------------------------------------------------------------

export interface GetFxRateRequest {
  from: CurrencyCode;
  to: CurrencyCode;
}

// ---------------------------------------------------------------------------
// Tier 2: Service Input (BFF -> Services)
// ---------------------------------------------------------------------------

export interface GetFxRateInput {
  actorUserId: string;
  from: CurrencyCode;
  to: CurrencyCode;
}

// ---------------------------------------------------------------------------
// Tier 3: Entity (Services only — ephemeral cached FX pair record)
// ---------------------------------------------------------------------------

export interface FxRateEntity {
  pair: string;
  from: CurrencyCode;
  to: CurrencyCode;
  rate: number;
  isFallback: boolean;
  expiresAt: number;
}

// ---------------------------------------------------------------------------
// Tier 5: API Resource (BFF -> Client UI)
// ---------------------------------------------------------------------------

export interface FxRateResource {
  from: CurrencyCode;
  to: CurrencyCode;
  rate: number;
  source: FxRateSource;
  isFallback: boolean;
}

// ---------------------------------------------------------------------------
// Tier 4: Service Output (Services -> SSR / BFF)
// ---------------------------------------------------------------------------

export type GetFxRateOutput = FxRateResource;

// ---------------------------------------------------------------------------
// Tier 6: API Response (BFF -> Client UI)
// ---------------------------------------------------------------------------

export type GetFxRateResponse = ApiResponse<FxRateResource>;
