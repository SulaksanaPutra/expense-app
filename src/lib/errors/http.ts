import {
  BadRequestError,
  ConflictError,
  DOMAIN_ERROR_CODES,
  DomainError,
  ForbiddenError,
  NotFoundError,
  RateLimitError,
  RateLimitExceededError,
  ServiceUnavailableError,
  TooManyRequestsError,
  UnauthorizedError,
  UnprocessableEntityError,
  ValidationError,
  isAppError,
} from "@/lib/errors";

export const DOMAIN_ERROR_HTTP_MAP: Record<
  (typeof DOMAIN_ERROR_CODES)[keyof typeof DOMAIN_ERROR_CODES],
  { status: number; code: string; message: string }
> = {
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
  [DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE]: {
    status: 503,
    code: DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE,
    message: "AI service is currently unavailable.",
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
  [DOMAIN_ERROR_CODES.QUERY_TIMEOUT]: {
    status: 504,
    code: DOMAIN_ERROR_CODES.QUERY_TIMEOUT,
    message:
      "This report query timed out. Try narrowing your date range or filters.",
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
  [DOMAIN_ERROR_CODES.TRANSFORM_MISSING_KEY]: {
    status: 500,
    code: DOMAIN_ERROR_CODES.TRANSFORM_MISSING_KEY,
    message: "Response transformation failed.",
  },
};

export const LEGACY_ERROR_HTTP_MAP: Record<
  string,
  { status: number; code: string; message: string }
> = {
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

const STATUS_ERROR_MESSAGE_MAP: Record<number, string> = {
  400: "Bad request.",
  401: "Authentication required.",
  403: "Access denied.",
  404: "Record not found.",
  409: "Operation conflicts with current state.",
  422: "Unprocessable entity.",
  429: "Too many requests.",
  500: "An unexpected error occurred.",
  503: "Service is unavailable.",
  504: "This report query timed out. Try narrowing your date range or filters.",
};

const FALLBACK_HTTP_ERROR: { status: number; code: string; message: string } = {
  status: 500,
  code: "INTERNAL_ERROR",
  message: "An unexpected error occurred.",
};

function isRateLimitError(err: DomainError): boolean {
  return (
    err instanceof RateLimitExceededError ||
    err instanceof RateLimitError ||
    err instanceof TooManyRequestsError ||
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
  if (
    typeof retryAfter === "number" &&
    Number.isFinite(retryAfter) &&
    retryAfter > 0
  ) {
    return { "Retry-After": String(Math.ceil(retryAfter)) };
  }
  return undefined;
}

export function mapDomainErrorToHttp(err: unknown): {
  status: number;
  code: string;
  message: string;
  headers?: Record<string, string>;
  details?: Record<string, unknown>;
} {
  if (err instanceof DomainError) {
    if (Object.prototype.hasOwnProperty.call(DOMAIN_ERROR_HTTP_MAP, err.code)) {
      const entry =
        DOMAIN_ERROR_HTTP_MAP[
          err.code as (typeof DOMAIN_ERROR_CODES)[keyof typeof DOMAIN_ERROR_CODES]
        ];
      const isServerError = entry.status >= 500;
      const headers = isRateLimitError(err)
        ? buildRateLimitHeaders(err)
        : undefined;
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

    if (Object.prototype.hasOwnProperty.call(LEGACY_ERROR_HTTP_MAP, err.code)) {
      const entry = LEGACY_ERROR_HTTP_MAP[err.code];
      const isServerError = entry.status >= 500;
      const headers = isRateLimitError(err)
        ? buildRateLimitHeaders(err)
        : undefined;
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

    const legacySubclassStatus =
      err instanceof ValidationError || err instanceof BadRequestError
        ? 400
        : err instanceof UnauthorizedError
          ? 401
          : err instanceof ForbiddenError
            ? 403
            : err instanceof NotFoundError
              ? 404
              : err instanceof ConflictError
                ? 409
                : err instanceof UnprocessableEntityError
                  ? 422
                  : err instanceof RateLimitError ||
                      err instanceof TooManyRequestsError
                    ? 429
                    : err instanceof ServiceUnavailableError
                      ? 503
                      : undefined;

    if (legacySubclassStatus !== undefined) {
      const isServerError = legacySubclassStatus >= 500;
      const headers = isRateLimitError(err)
        ? buildRateLimitHeaders(err)
        : undefined;
      const message = Object.prototype.hasOwnProperty.call(
        STATUS_ERROR_MESSAGE_MAP,
        legacySubclassStatus,
      )
        ? STATUS_ERROR_MESSAGE_MAP[legacySubclassStatus]
        : FALLBACK_HTTP_ERROR.message;
      return {
        status: legacySubclassStatus,
        code: isServerError ? FALLBACK_HTTP_ERROR.code : err.code,
        message,
        ...(headers ? { headers } : {}),
        ...(!isServerError && err.details !== undefined
          ? { details: err.details }
          : {}),
      };
    }

    if (
      isAppError(err) &&
      err.status !== undefined &&
      typeof err.status === "number" &&
      Number.isInteger(err.status) &&
      err.status >= 400 &&
      err.status <= 599
    ) {
      const isServerError = err.status >= 500;
      const headers =
        isRateLimitError(err) || err.status === 429
          ? buildRateLimitHeaders(err)
          : undefined;
      const message = Object.prototype.hasOwnProperty.call(
        STATUS_ERROR_MESSAGE_MAP,
        err.status,
      )
        ? STATUS_ERROR_MESSAGE_MAP[err.status]
        : FALLBACK_HTTP_ERROR.message;
      return {
        status: err.status,
        code: isServerError ? FALLBACK_HTTP_ERROR.code : err.code,
        message,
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
