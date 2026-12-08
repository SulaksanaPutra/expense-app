import {
  DOMAIN_ERROR_CODES,
  DomainError,
  RateLimitError,
  RateLimitExceededError,
  isAppError,
  type DomainErrorCode,
  type DomainErrorDetails,
} from "@/lib/errors";

export interface HttpErrorMapping {
  status: number;
  code: string;
  message: string;
  headers?: Record<string, string>;
  details?: DomainErrorDetails;
}

interface HttpErrorEntry {
  status: number;
  code: string;
  message: string;
}

export const DOMAIN_ERROR_HTTP_MAP: Record<DomainErrorCode, HttpErrorEntry> = {
  [DOMAIN_ERROR_CODES.SERVICE_NOT_CONFIGURED]: {
    status: 503,
    code: DOMAIN_ERROR_CODES.SERVICE_NOT_CONFIGURED,
    message: "Service is not configured.",
  },
  [DOMAIN_ERROR_CODES.ADMIN_SERVICE_NOT_CONFIGURED]: {
    status: 503,
    code: DOMAIN_ERROR_CODES.ADMIN_SERVICE_NOT_CONFIGURED,
    message: "Admin service is not configured.",
  },
  [DOMAIN_ERROR_CODES.UNAUTHENTICATED]: {
    status: 401,
    code: DOMAIN_ERROR_CODES.UNAUTHENTICATED,
    message: "Authentication required.",
  },
  [DOMAIN_ERROR_CODES.RECORD_NOT_FOUND]: {
    status: 404,
    code: DOMAIN_ERROR_CODES.RECORD_NOT_FOUND,
    message: "Record not found.",
  },
  [DOMAIN_ERROR_CODES.DUPLICATE_RECORD]: {
    status: 409,
    code: DOMAIN_ERROR_CODES.DUPLICATE_RECORD,
    message: "Record already exists.",
  },
  [DOMAIN_ERROR_CODES.REFERENCE_CONFLICT]: {
    status: 409,
    code: DOMAIN_ERROR_CODES.REFERENCE_CONFLICT,
    message: "Operation conflicts with a referenced record.",
  },
  [DOMAIN_ERROR_CODES.DOMAIN_CONFLICT]: {
    status: 409,
    code: DOMAIN_ERROR_CODES.DOMAIN_CONFLICT,
    message: "Operation conflicts with current domain state.",
  },
  [DOMAIN_ERROR_CODES.ACCESS_DENIED]: {
    status: 403,
    code: DOMAIN_ERROR_CODES.ACCESS_DENIED,
    message: "Access denied.",
  },
  [DOMAIN_ERROR_CODES.DATABASE_OPERATION_ERROR]: {
    status: 500,
    code: DOMAIN_ERROR_CODES.DATABASE_OPERATION_ERROR,
    message: "Database operation failed.",
  },
  [DOMAIN_ERROR_CODES.VALIDATION_ERROR]: {
    status: 400,
    code: DOMAIN_ERROR_CODES.VALIDATION_ERROR,
    message: "Validation failed.",
  },
  [DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED]: {
    status: 429,
    code: DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED,
    message: "Too many requests.",
  },
};

export const LEGACY_ERROR_HTTP_MAP: Record<string, HttpErrorEntry> = {
  BAD_REQUEST: {
    status: 400,
    code: "BAD_REQUEST",
    message: "Bad request.",
  },
  UNAUTHORIZED: {
    status: 401,
    code: "UNAUTHORIZED",
    message: "Authentication required.",
  },
  FORBIDDEN: {
    status: 403,
    code: "FORBIDDEN",
    message: "Access denied.",
  },
  NOT_FOUND: {
    status: 404,
    code: "NOT_FOUND",
    message: "Record not found.",
  },
  CONFLICT: {
    status: 409,
    code: "CONFLICT",
    message: "Operation conflicts with current state.",
  },
  UNPROCESSABLE_ENTITY: {
    status: 422,
    code: "UNPROCESSABLE_ENTITY",
    message: "Unprocessable entity.",
  },
  RATE_LIMITED: {
    status: 429,
    code: "RATE_LIMITED",
    message: "Too many requests.",
  },
  TOO_MANY_REQUESTS: {
    status: 429,
    code: "TOO_MANY_REQUESTS",
    message: "Too many requests.",
  },
  INTERNAL_ERROR: {
    status: 500,
    code: "INTERNAL_ERROR",
    message: "An unexpected error occurred.",
  },
  SERVICE_UNAVAILABLE: {
    status: 503,
    code: "SERVICE_UNAVAILABLE",
    message: "Service is unavailable.",
  },
};

const FALLBACK_HTTP_ERROR: HttpErrorEntry = {
  status: 500,
  code: "INTERNAL_ERROR",
  message: "An unexpected error occurred.",
};

function isKnownDomainErrorCode(code: string): code is DomainErrorCode {
  return Object.prototype.hasOwnProperty.call(DOMAIN_ERROR_HTTP_MAP, code);
}

function isKnownLegacyErrorCode(code: string): boolean {
  return Object.prototype.hasOwnProperty.call(LEGACY_ERROR_HTTP_MAP, code);
}

function isRateLimitError(err: DomainError): boolean {
  return (
    err instanceof RateLimitExceededError ||
    err instanceof RateLimitError ||
    err.code === DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED ||
    err.code === "RATE_LIMITED" ||
    err.code === "TOO_MANY_REQUESTS"
  );
}

function buildRateLimitHeaders(
  err: DomainError,
): Record<string, string> | undefined {
  const retryAfter =
    err instanceof RateLimitError && err.retryAfterSeconds !== undefined
      ? err.retryAfterSeconds
      : err.details?.retryAfterSeconds;
  if (typeof retryAfter === "number" && Number.isFinite(retryAfter) && retryAfter > 0) {
    return { "Retry-After": String(retryAfter) };
  }
  return undefined;
}

export function mapDomainErrorToHttp(err: unknown): HttpErrorMapping {
  if (err instanceof DomainError) {
    if (isKnownDomainErrorCode(err.code)) {
      const entry = DOMAIN_ERROR_HTTP_MAP[err.code];
      const isServerError = entry.status >= 500;
      const headers = isRateLimitError(err) ? buildRateLimitHeaders(err) : undefined;
      return {
        status: entry.status,
        code: entry.code,
        message: entry.message,
        ...(headers ? { headers } : {}),
        ...(!isServerError && err.details !== undefined
          ? { details: err.details }
          : {}),
      };
    }

    if (isKnownLegacyErrorCode(err.code)) {
      const entry = LEGACY_ERROR_HTTP_MAP[err.code];
      const isServerError = entry.status >= 500;
      const headers = isRateLimitError(err) ? buildRateLimitHeaders(err) : undefined;
      const message =
        !isServerError && isAppError(err) && err.message && err.message !== err.code
          ? err.message
          : entry.message;
      return {
        status: entry.status,
        code: entry.code,
        message,
        ...(headers ? { headers } : {}),
        ...(!isServerError && err.details !== undefined
          ? { details: err.details }
          : {}),
      };
    }

    if (isAppError(err) && err.status !== undefined) {
      const isServerError = err.status >= 500;
      const headers = isRateLimitError(err) ? buildRateLimitHeaders(err) : undefined;
      return {
        status: err.status,
        code: err.code,
        message: isServerError
          ? FALLBACK_HTTP_ERROR.message
          : err.message || FALLBACK_HTTP_ERROR.message,
        ...(headers ? { headers } : {}),
        ...(!isServerError && err.details !== undefined
          ? { details: err.details }
          : {}),
      };
    }
  }

  return {
    status: FALLBACK_HTTP_ERROR.status,
    code: FALLBACK_HTTP_ERROR.code,
    message: FALLBACK_HTTP_ERROR.message,
  };
}
