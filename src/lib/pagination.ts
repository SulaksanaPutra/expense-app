import type { PaginationMeta, PaginationRequest } from "@/dto/common";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface PaginationOptions {
  defaultPageSize?: number;
  maxPageSize?: number;
}

export interface PaginationRange {
  page: number;
  pageSize: number;
  from: number;
  to: number;
}

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta;
}

function normalizePositiveInt(
  value: number | undefined,
  fallback: number,
  max?: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fallback;
  }
  const truncated = Math.trunc(value);
  if (truncated < 1) {
    return 1;
  }
  if (max !== undefined && truncated > max) {
    return max;
  }
  return truncated;
}

export function getPaginationRange(
  request?: PaginationRequest,
  options?: PaginationOptions,
): PaginationRange {
  const defaultPageSize = normalizePositiveInt(
    options?.defaultPageSize,
    DEFAULT_PAGE_SIZE,
  );
  const maxPageSize = normalizePositiveInt(
    options?.maxPageSize,
    MAX_PAGE_SIZE,
  );
  const page = normalizePositiveInt(request?.page, 1);
  const pageSize = normalizePositiveInt(
    request?.pageSize,
    defaultPageSize,
    maxPageSize,
  );
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;

  return {
    page,
    pageSize,
    from,
    to,
  };
}

export function buildPaginationMeta(
  totalItems: number,
  requestedPage?: number,
  requestedPageSize?: number,
  options?: PaginationOptions,
): PaginationMeta {
  const safeTotalItems =
    typeof totalItems === "number" && Number.isFinite(totalItems)
      ? Math.max(0, Math.trunc(totalItems))
      : 0;
  const defaultPageSize = normalizePositiveInt(
    options?.defaultPageSize,
    DEFAULT_PAGE_SIZE,
  );
  const maxPageSize = normalizePositiveInt(
    options?.maxPageSize,
    MAX_PAGE_SIZE,
  );
  const pageSize = normalizePositiveInt(
    requestedPageSize,
    defaultPageSize,
    maxPageSize,
  );
  const totalPages = Math.max(1, Math.ceil(safeTotalItems / pageSize));
  const page = Math.min(
    normalizePositiveInt(requestedPage, 1),
    totalPages,
  );

  return {
    page,
    pageSize,
    totalItems: safeTotalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

export function paginateItems<T>(
  items: readonly T[],
  request?: PaginationRequest,
  options?: PaginationOptions,
): PaginatedResult<T> {
  const pagination = buildPaginationMeta(
    items.length,
    request?.page,
    request?.pageSize,
    options,
  );
  const offset = (pagination.page - 1) * pagination.pageSize;

  return {
    items: items.slice(offset, offset + pagination.pageSize),
    pagination,
  };
}
