import type { PaginationMeta, PaginationRequest } from "@/dto/common";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface PaginatedSliceResult<T> {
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

export function buildPaginationMeta(
  totalItems: number,
  requestedPage?: number,
  requestedPageSize?: number,
): PaginationMeta {
  const safeTotalItems =
    typeof totalItems === "number" && Number.isFinite(totalItems)
      ? Math.max(0, Math.trunc(totalItems))
      : 0;
  const pageSize = normalizePositiveInt(
    requestedPageSize,
    DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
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
): PaginatedSliceResult<T> {
  const pagination = buildPaginationMeta(
    items.length,
    request?.page,
    request?.pageSize,
  );
  const offset = (pagination.page - 1) * pagination.pageSize;

  return {
    items: items.slice(offset, offset + pagination.pageSize),
    pagination,
  };
}
