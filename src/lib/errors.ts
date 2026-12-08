export class AppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly headers?: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code: string,
    options?: {
      details?: unknown;
      headers?: Record<string, string>;
    },
  ) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
    this.details = options?.details;
    this.headers = options?.headers;
  }
}

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

export class ValidationError extends AppError {
  constructor(message = "Validation failed", details?: unknown) {
    super(message, 400, "VALIDATION_ERROR", { details });
  }
}

export class BadRequestError extends AppError {
  constructor(
    message = "Bad request",
    code = "BAD_REQUEST",
    details?: unknown,
  ) {
    super(message, 400, code, { details });
  }
}

export class UnauthorizedError extends AppError {
  constructor(
    message = "Authentication required",
    code = "UNAUTHORIZED",
  ) {
    super(message, 401, code);
  }
}

export class ForbiddenError extends AppError {
  constructor(
    message = "Forbidden",
    code = "FORBIDDEN",
    details?: unknown,
  ) {
    super(message, 403, code, { details });
  }
}

export class NotFoundError extends AppError {
  constructor(
    message = "Resource not found",
    code = "NOT_FOUND",
    details?: unknown,
  ) {
    super(message, 404, code, { details });
  }
}

export class ConflictError extends AppError {
  constructor(
    message = "Conflict",
    code = "CONFLICT",
    details?: unknown,
  ) {
    super(message, 409, code, { details });
  }
}

export class UnprocessableEntityError extends AppError {
  constructor(
    message = "Unprocessable entity",
    code = "UNPROCESSABLE_ENTITY",
    details?: unknown,
  ) {
    super(message, 422, code, { details });
  }
}

export class RateLimitError extends AppError {
  constructor(
    message = "Too many requests",
    retryAfterSeconds?: number,
    code = "RATE_LIMITED",
    details?: unknown,
  ) {
    super(message, 429, code, {
      details:
        details !== undefined
          ? details
          : retryAfterSeconds !== undefined
            ? { retryAfterSeconds }
            : undefined,
      headers: retryAfterSeconds
        ? { "Retry-After": String(retryAfterSeconds) }
        : undefined,
    });
  }
}

export class InternalServerError extends AppError {
  constructor(
    message = "Internal server error",
    code = "INTERNAL_ERROR",
    details?: unknown,
  ) {
    super(message, 500, code, { details });
  }
}

export class ServiceUnavailableError extends AppError {
  constructor(
    message = "Service unavailable",
    code = "SERVICE_UNAVAILABLE",
    details?: unknown,
  ) {
    super(message, 503, code, { details });
  }
}
