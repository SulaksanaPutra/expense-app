export type Uuid = string;
export type IsoDateString = string;
export type CurrencyCode = string;
export type SortDirection = "asc" | "desc";
export type ExportFormat = "csv" | "json";

export interface PaginationRequest {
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

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface ApiMeta {
  pagination?: PaginationMeta;
  truncated?: boolean;
  totalCount?: number;
  limit?: number;
  groupId?: Uuid;
  cycleSlug?: string;
  lastSyncedAt?: IsoDateString | null;
}

export interface ApiResponse<T, M = ApiMeta> {
  data: T;
  meta?: M;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  details?: unknown;
}
