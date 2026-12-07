/**
 * Canonical BFF response envelopes, pagination, and shared action primitives.
 * Pure type-only module — zero runtime code.
 */

export type Uuid = string;
export type IsoDateString = string;
export type CurrencyCode = string;
export type SortDirection = "asc" | "desc";

export interface ApiResponse<T, M = Record<string, unknown>> {
  data: T;
  meta?: M;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  details?: unknown;
}

export interface PaginationParams {
  page?: number;
  pageSize?: number;
  cursor?: string;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ActionFailure {
  ok: false;
  error: string;
  code?: string;
  details?: unknown;
  status?: number;
}

export type ActionResult<T = void> =
  | (T extends void ? { ok: true } : { ok: true; data: T })
  | ActionFailure;
