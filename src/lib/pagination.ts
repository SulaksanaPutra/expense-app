import type { PaginationRequest } from "@/dto/common";

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

function normalizePositiveInt(
  value: number | undefined,
  fallback: number,
  max?: number,
): number {
  const safeMax =
    max !== undefined ? Math.min(max, Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER;
  const safeFallback = Math.min(Math.max(Math.trunc(fallback), 1), safeMax);
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return safeFallback;
  }
  const truncated = Math.trunc(value);
  if (truncated < 1) {
    return 1;
  }
  if (truncated > safeMax) {
    return safeMax;
  }
  return truncated;
}

export function getPaginationRange(
  request?: PaginationRequest,
  options?: { defaultPageSize?: number; maxPageSize?: number },
): { page: number; pageSize: number; from: number; to: number } {
  const maxPageSize = normalizePositiveInt(
    options?.maxPageSize,
    MAX_PAGE_SIZE,
  );
  const defaultPageSize = normalizePositiveInt(
    options?.defaultPageSize,
    DEFAULT_PAGE_SIZE,
    maxPageSize,
  );
  const pageSize = normalizePositiveInt(
    request?.pageSize,
    defaultPageSize,
    maxPageSize,
  );
  const maxSafePage = Math.max(
    1,
    Math.floor(Number.MAX_SAFE_INTEGER / pageSize),
  );
  const page = normalizePositiveInt(request?.page, 1, maxSafePage);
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
  options?: { defaultPageSize?: number; maxPageSize?: number },
): {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
} {
  const safeTotalItems =
    typeof totalItems === "number" && Number.isFinite(totalItems)
      ? Math.min(Math.max(0, Math.trunc(totalItems)), Number.MAX_SAFE_INTEGER)
      : 0;
  const maxPageSize = normalizePositiveInt(
    options?.maxPageSize,
    MAX_PAGE_SIZE,
  );
  const defaultPageSize = normalizePositiveInt(
    options?.defaultPageSize,
    DEFAULT_PAGE_SIZE,
    maxPageSize,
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
