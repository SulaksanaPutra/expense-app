import type {
  DomainErrorCode,
  DomainErrorDetails,
  RateLimitExceededDetails,
} from "@/types/lib";

export type {
  DomainErrorCode,
  DomainErrorDetails,
  RateLimitExceededDetails,
} from "@/types/lib";

export const DOMAIN_ERROR_CODES = {
  SERVICE_NOT_CONFIGURED: "SERVICE_NOT_CONFIGURED",
  ADMIN_SERVICE_NOT_CONFIGURED: "ADMIN_SERVICE_NOT_CONFIGURED",
  UNAUTHENTICATED: "UNAUTHENTICATED",
  RECORD_NOT_FOUND: "RECORD_NOT_FOUND",
  DUPLICATE_RECORD: "DUPLICATE_RECORD",
  REFERENCE_CONFLICT: "REFERENCE_CONFLICT",
  DOMAIN_CONFLICT: "DOMAIN_CONFLICT",
  ACCESS_DENIED: "ACCESS_DENIED",
  DATABASE_OPERATION_ERROR: "DATABASE_OPERATION_ERROR",
  VALIDATION_ERROR: "VALIDATION_ERROR",
  RATE_LIMIT_EXCEEDED: "RATE_LIMIT_EXCEEDED",
} as const satisfies Record<DomainErrorCode, DomainErrorCode>;

export class DomainError extends Error {
  readonly code: string;
  readonly details?: DomainErrorDetails;

  constructor(code: string, details?: DomainErrorDetails) {
    super(code);
    this.name = new.target.name;
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export function isDomainError(err: unknown): err is DomainError {
  return err instanceof DomainError;
}

export class ServiceNotConfiguredError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.SERVICE_NOT_CONFIGURED, details);
  }
}

export class AdminServiceNotConfiguredError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.ADMIN_SERVICE_NOT_CONFIGURED, details);
  }
}

export class UnauthenticatedError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.UNAUTHENTICATED, details);
  }
}

export class RecordNotFoundError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.RECORD_NOT_FOUND, details);
  }
}

export class DuplicateRecordError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.DUPLICATE_RECORD, details);
  }
}

export class ReferenceConflictError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.REFERENCE_CONFLICT, details);
  }
}

export class DomainConflictError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.DOMAIN_CONFLICT, details);
  }
}

export class AccessDeniedError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.ACCESS_DENIED, details);
  }
}

export class DatabaseOperationError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.DATABASE_OPERATION_ERROR, details);
  }
}

export class ValidationDomainError extends DomainError {
  constructor(details?: DomainErrorDetails) {
    super(DOMAIN_ERROR_CODES.VALIDATION_ERROR, details);
  }
}

export class RateLimitExceededError extends DomainError {
  constructor(details?: RateLimitExceededDetails) {
    super(DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED, details);
  }
}

export class AppError extends DomainError {
  readonly status?: number;

  constructor(
    messageOrCode: string,
    status?: number,
    code?: string,
    options?: {
      details?: unknown;
    },
  ) {
    const resolvedCode = code ?? messageOrCode;
    const normalizedDetails =
      options?.details !== undefined &&
      typeof options.details === "object" &&
      options.details !== null
        ? (options.details as DomainErrorDetails)
        : undefined;
    super(resolvedCode, normalizedDetails);
    this.status = status;
    if (messageOrCode !== resolvedCode) {
      this.message = messageOrCode;
    }
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export class ValidationError extends AppError {
  constructor(message = "VALIDATION_ERROR", details?: unknown) {
    super(message, undefined, "VALIDATION_ERROR", { details });
  }
}

export class BadRequestError extends AppError {
  constructor(
    message = "BAD_REQUEST",
    code = "BAD_REQUEST",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "UNAUTHORIZED", code = "UNAUTHORIZED") {
    super(message, undefined, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "FORBIDDEN",
    code = "FORBIDDEN",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = "NOT_FOUND",
    code = "NOT_FOUND",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class ConflictError extends AppError {
  constructor(
    message = "CONFLICT",
    code = "CONFLICT",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(
    message = "UNPROCESSABLE_ENTITY",
    code = "UNPROCESSABLE_ENTITY",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class RateLimitError extends AppError {
  readonly retryAfterSeconds?: number;

  constructor(
    message = "RATE_LIMITED",
    retryAfterSeconds?: number,
    code = "RATE_LIMITED",
    details?: unknown,
  ) {
    super(message, undefined, code, {
      details:
        details !== undefined
          ? details
          : retryAfterSeconds !== undefined
            ? { retryAfterSeconds }
            : undefined,
    });
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}

export class TooManyRequestsError extends AppError {
  constructor(
    message = "RATE_LIMIT_EXCEEDED",
    code = "RATE_LIMIT_EXCEEDED",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class InternalServerError extends AppError {
  constructor(
    message = "INTERNAL_ERROR",
    code = "INTERNAL_ERROR",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = "SERVICE_UNAVAILABLE",
    code = "SERVICE_UNAVAILABLE",
    details?: unknown,
  ) {
    super(message, undefined, code, { details });
  }
}
