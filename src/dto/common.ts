export interface PaginationRequest {
  page?: number;
  pageSize?: number;
  cursor?: string;
}

export interface PaginationResponse {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface ApiResponse<
  T,
  M = {
    pagination?: PaginationResponse;
    isMock?: boolean;
    truncated?: boolean;
    totalCount?: number;
    limit?: number;
    groupId?: string;
    cycleSlug?: string;
    lastSyncedAt?: string | null;
  },
> {
  data: T;
  meta?: M;
}

export interface ApiErrorResponse {
  error: string;
  code?: string;
  details?: unknown;
}
