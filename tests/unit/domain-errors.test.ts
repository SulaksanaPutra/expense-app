import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AccessDeniedError,
  AdminServiceNotConfiguredError,
  AiServiceUnavailableError,
  AppError,
  BadRequestError,
  ConflictError,
  DOMAIN_ERROR_CODES,
  DatabaseOperationError,
  DomainConflictError,
  DomainError,
  DuplicateRecordError,
  ForbiddenError,
  InternalServerError,
  NotFoundError,
  QueryTimeoutError,
  RateLimitError,
  RateLimitExceededError,
  RecordNotFoundError,
  ReferenceConflictError,
  ServiceNotConfiguredError,
  ServiceUnavailableError,
  TooManyRequestsError,
  UnauthenticatedError,
  UnauthorizedError,
  UnprocessableEntityError,
  ValidationDomainError,
} from "@/lib/errors";
import { DOMAIN_ERROR_HTTP_MAP, mapDomainErrorToHttp } from "@/lib/errors/http";
import { handleSsrError } from "@/lib/errors/ssr";

const { redirectMock, notFoundMock } = vi.hoisted(() => ({
  redirectMock: vi.fn((url: string): never => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  notFoundMock: vi.fn((): never => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
  notFound: notFoundMock,
}));

describe("Transport-Agnostic Domain Error Registry (src/lib/errors.ts)", () => {
  const cases = [
    {
      Ctor: ServiceNotConfiguredError,
      code: DOMAIN_ERROR_CODES.SERVICE_NOT_CONFIGURED,
      expectedStatus: 503,
    },
    {
      Ctor: AdminServiceNotConfiguredError,
      code: DOMAIN_ERROR_CODES.ADMIN_SERVICE_NOT_CONFIGURED,
      expectedStatus: 503,
    },
    {
      Ctor: AiServiceUnavailableError,
      code: DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE,
      expectedStatus: 503,
    },
    {
      Ctor: UnauthenticatedError,
      code: DOMAIN_ERROR_CODES.UNAUTHENTICATED,
      expectedStatus: 401,
    },
    {
      Ctor: RecordNotFoundError,
      code: DOMAIN_ERROR_CODES.RECORD_NOT_FOUND,
      expectedStatus: 404,
    },
    {
      Ctor: DuplicateRecordError,
      code: DOMAIN_ERROR_CODES.DUPLICATE_RECORD,
      expectedStatus: 409,
    },
    {
      Ctor: ReferenceConflictError,
      code: DOMAIN_ERROR_CODES.REFERENCE_CONFLICT,
      expectedStatus: 409,
    },
    {
      Ctor: DomainConflictError,
      code: DOMAIN_ERROR_CODES.DOMAIN_CONFLICT,
      expectedStatus: 409,
    },
    {
      Ctor: AccessDeniedError,
      code: DOMAIN_ERROR_CODES.ACCESS_DENIED,
      expectedStatus: 403,
    },
    {
      Ctor: DatabaseOperationError,
      code: DOMAIN_ERROR_CODES.DATABASE_OPERATION_ERROR,
      expectedStatus: 500,
    },
    {
      Ctor: QueryTimeoutError,
      code: DOMAIN_ERROR_CODES.QUERY_TIMEOUT,
      expectedStatus: 504,
    },
    {
      Ctor: ValidationDomainError,
      code: DOMAIN_ERROR_CODES.VALIDATION_ERROR,
      expectedStatus: 400,
    },
    {
      Ctor: RateLimitExceededError,
      code: DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED,
      expectedStatus: 429,
    },
  ] as const;

  it("instantiates every canonical domain error with code, optional details, and zero HTTP status properties", () => {
    for (const { Ctor, code } of cases) {
      const bare = new Ctor();
      expect(bare).toBeInstanceOf(Error);
      expect(bare).toBeInstanceOf(DomainError);
      expect(bare.code).toBe(code);
      expect(bare.message).toBe(code);
      expect(bare.details).toBeUndefined();
      expect("statusCode" in bare).toBe(false);
      expect("status" in bare).toBe(false);

      const withDetails = new Ctor({ resource: "group", id: "grp-1" });
      expect(withDetails.code).toBe(code);
      expect(withDetails.details).toEqual({ resource: "group", id: "grp-1" });
      expect("statusCode" in withDetails).toBe(false);
      expect("status" in withDetails).toBe(false);
    }
  });

  it("does not attach HTTP headers on AppError or RateLimitError", () => {
    const rateLimitErr = new RateLimitError("Too fast", 30);
    expect("headers" in rateLimitErr).toBe(false);
    expect(rateLimitErr.retryAfterSeconds).toBe(30);
    expect(rateLimitErr.details).toEqual({ retryAfterSeconds: 30 });

    const appErr = new AppError("Bad input", 400, "BAD_REQUEST");
    expect("headers" in appErr).toBe(false);
  });

  it("does not treat plain Errors or non-error values as DomainError instances", () => {
    expect(new Error("boom")).not.toBeInstanceOf(DomainError);
    expect("UNAUTHENTICATED").not.toBeInstanceOf(DomainError);
    expect(null).not.toBeInstanceOf(DomainError);
    expect(undefined).not.toBeInstanceOf(DomainError);
  });
});

describe("Centralized HTTP Error Mapper (src/lib/errors/http.ts)", () => {
  it("maps every canonical domain error code to its expected HTTP status, code, and message", () => {
    const instances = [
      {
        err: new ServiceNotConfiguredError(),
        status: 503,
        code: "SERVICE_NOT_CONFIGURED",
      },
      {
        err: new AdminServiceNotConfiguredError(),
        status: 503,
        code: "ADMIN_SERVICE_NOT_CONFIGURED",
      },
      {
        err: new AiServiceUnavailableError(),
        status: 503,
        code: "AI_SERVICE_UNAVAILABLE",
      },
      { err: new UnauthenticatedError(), status: 401, code: "UNAUTHENTICATED" },
      {
        err: new RecordNotFoundError({ table: "groups" }),
        status: 404,
        code: "RECORD_NOT_FOUND",
      },
      {
        err: new DuplicateRecordError({ field: "email" }),
        status: 409,
        code: "DUPLICATE_RECORD",
      },
      {
        err: new ReferenceConflictError(),
        status: 409,
        code: "REFERENCE_CONFLICT",
      },
      {
        err: new DomainConflictError({ reason: "locked" }),
        status: 409,
        code: "DOMAIN_CONFLICT",
      },
      { err: new AccessDeniedError(), status: 403, code: "ACCESS_DENIED" },
      {
        err: new DatabaseOperationError(),
        status: 500,
        code: "DATABASE_OPERATION_ERROR",
      },
      { err: new QueryTimeoutError(), status: 504, code: "QUERY_TIMEOUT" },
      {
        err: new ValidationDomainError({ field: "amount" }),
        status: 400,
        code: "VALIDATION_ERROR",
      },
      {
        err: new RateLimitExceededError(),
        status: 429,
        code: "RATE_LIMIT_EXCEEDED",
      },
      {
        err: new DomainError(DOMAIN_ERROR_CODES.TRANSFORM_MISSING_KEY),
        status: 500,
        code: "TRANSFORM_MISSING_KEY",
      },
    ];

    expect(Object.keys(DOMAIN_ERROR_HTTP_MAP)).toHaveLength(instances.length);

    for (const { err, status, code } of instances) {
      const mapped = mapDomainErrorToHttp(err);
      expect(mapped.status).toBe(status);
      expect(mapped.code).toBe(code);
      expect(typeof mapped.message).toBe("string");
      expect(mapped.message.length).toBeGreaterThan(0);
      if (status < 500 && err.details !== undefined) {
        expect(mapped.details).toEqual(err.details);
      }
    }
  });

  it("omits details from 5xx domain errors and redacts raw AppError 5xx messages", () => {
    const dbErr = mapDomainErrorToHttp(
      new DatabaseOperationError({
        query: "SELECT * FROM users",
        pgCode: "23505",
      }),
    );
    expect(dbErr.status).toBe(500);
    expect(dbErr.details).toBeUndefined();

    const timeoutErr = mapDomainErrorToHttp(
      new QueryTimeoutError({
        code: "57014",
        supabaseMessage: "canceling statement due to statement timeout",
      }),
    );
    expect(timeoutErr.status).toBe(504);
    expect(timeoutErr.code).toBe(DOMAIN_ERROR_CODES.QUERY_TIMEOUT);
    expect(timeoutErr.message).toBe(
      "This report query timed out. Try narrowing your date range or filters.",
    );
    expect(timeoutErr.details).toBeUndefined();

    const svcErr = mapDomainErrorToHttp(
      new ServiceNotConfiguredError({ envVar: "SUPABASE_URL" }),
    );
    expect(svcErr.status).toBe(503);
    expect(svcErr.details).toBeUndefined();

    const adminErr = mapDomainErrorToHttp(
      new AdminServiceNotConfiguredError({
        envVar: "SUPABASE_SERVICE_ROLE_KEY",
      }),
    );
    expect(adminErr.status).toBe(503);
    expect(adminErr.details).toBeUndefined();

    const internalErr = mapDomainErrorToHttp(
      new InternalServerError("leaked stack trace", "INTERNAL_ERROR", {
        host: "10.0.0.1",
      }),
    );
    expect(internalErr.status).toBe(500);
    expect(internalErr.message).toBe("An unexpected error occurred.");
    expect(internalErr.details).toBeUndefined();

    const unavailableErr = mapDomainErrorToHttp(
      new ServiceUnavailableError(
        "redis down at 10.0.0.2",
        "SERVICE_UNAVAILABLE",
        { port: 6379 },
      ),
    );
    expect(unavailableErr.status).toBe(503);
    expect(unavailableErr.message).toBe("Service is unavailable.");
    expect(unavailableErr.details).toBeUndefined();

    const rawApp500 = mapDomainErrorToHttp(
      new AppError("raw internal secret", 502, "UPSTREAM_FAILURE", {
        details: { token: "secret" },
      }),
    );
    expect(rawApp500.status).toBe(502);
    expect(rawApp500.code).toBe("INTERNAL_ERROR");
    expect(rawApp500.message).toBe("An unexpected error occurred.");
    expect(rawApp500.details).toBeUndefined();
  });

  it("maps legacy AppError subclasses to their expected 4xx statuses and Retry-After header", () => {
    expect(
      mapDomainErrorToHttp(new BadRequestError("Invalid input")),
    ).toMatchObject({
      status: 400,
      code: "BAD_REQUEST",
      message: "Bad request.",
    });
    expect(mapDomainErrorToHttp(new UnauthorizedError())).toMatchObject({
      status: 401,
      code: "UNAUTHORIZED",
      message: "Authentication required.",
    });
    expect(mapDomainErrorToHttp(new ForbiddenError())).toMatchObject({
      status: 403,
      code: "FORBIDDEN",
      message: "Access denied.",
    });
    expect(
      mapDomainErrorToHttp(new NotFoundError("Missing item")),
    ).toMatchObject({
      status: 404,
      code: "NOT_FOUND",
      message: "Record not found.",
    });
    expect(mapDomainErrorToHttp(new ConflictError())).toMatchObject({
      status: 409,
      code: "CONFLICT",
      message: "Operation conflicts with current state.",
    });
    expect(mapDomainErrorToHttp(new UnprocessableEntityError())).toMatchObject({
      status: 422,
      code: "UNPROCESSABLE_ENTITY",
      message: "Unprocessable entity.",
    });

    const rateLimited = mapDomainErrorToHttp(
      new RateLimitError("Slow down", 25),
    );
    expect(rateLimited).toEqual({
      status: 429,
      code: "RATE_LIMITED",
      message: "Too many requests.",
      headers: { "Retry-After": "25" },
      details: { retryAfterSeconds: 25 },
    });

    const tooMany = mapDomainErrorToHttp(
      new TooManyRequestsError("Too many requests", "TOO_MANY_REQUESTS", {
        retryAfterSeconds: 60,
      }),
    );
    expect(tooMany).toEqual({
      status: 429,
      code: "TOO_MANY_REQUESTS",
      message: "Too many requests.",
      headers: { "Retry-After": "60" },
      details: { retryAfterSeconds: 60 },
    });

    expect(
      mapDomainErrorToHttp(new ConflictError("internal", "CUSTOM_CONFLICT")),
    ).toEqual({
      status: 409,
      code: "CUSTOM_CONFLICT",
      message: "Operation conflicts with current state.",
    });

    expect(mapDomainErrorToHttp(new AppError("x", 999, "BAD"))).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    });
  });

  it("includes Retry-After header for RateLimitExceededError when details.retryAfterSeconds is present", () => {
    const withRetry = mapDomainErrorToHttp(
      new RateLimitExceededError({ retryAfterSeconds: 45, scope: "api" }),
    );
    expect(withRetry).toEqual({
      status: 429,
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests.",
      headers: { "Retry-After": "45" },
      details: { retryAfterSeconds: 45, scope: "api" },
    });

    const withoutRetry = mapDomainErrorToHttp(new RateLimitExceededError());
    expect(withoutRetry.headers).toBeUndefined();
  });

  it("does not emit Retry-After header for non-positive or non-finite retryAfterSeconds", () => {
    const invalidValues = [0, -5, Number.NaN, Number.POSITIVE_INFINITY];

    for (const value of invalidValues) {
      const domainMapped = mapDomainErrorToHttp(
        new RateLimitExceededError({ retryAfterSeconds: value }),
      );
      expect(domainMapped.status).toBe(429);
      expect(domainMapped.headers).toBeUndefined();

      const legacyMapped = mapDomainErrorToHttp(
        new RateLimitError("RATE_LIMITED", value),
      );
      expect(legacyMapped.status).toBe(429);
      expect(legacyMapped.headers).toBeUndefined();
    }
  });

  it("falls back to generic 500 INTERNAL_ERROR for unknown errors", () => {
    const expected = {
      status: 500,
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    };

    expect(mapDomainErrorToHttp(new Error("sensitive db string"))).toEqual(
      expected,
    );
    expect(mapDomainErrorToHttp("unexpected")).toEqual(expected);
    expect(mapDomainErrorToHttp(null)).toEqual(expected);
    expect(mapDomainErrorToHttp(undefined)).toEqual(expected);
    expect(
      mapDomainErrorToHttp(new DomainError("UNKNOWN_CUSTOM_CODE")),
    ).toEqual(expected);
  });
});

describe("Shared SSR Error Boundary Helper (src/lib/errors/ssr.ts)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("redirects to /login on UnauthenticatedError and UnauthorizedError", () => {
    expect(() => handleSsrError(new UnauthenticatedError())).toThrow(
      "NEXT_REDIRECT:/login",
    );
    expect(redirectMock).toHaveBeenCalledWith("/login");

    expect(() => handleSsrError(new UnauthorizedError())).toThrow(
      "NEXT_REDIRECT:/login",
    );
    expect(redirectMock).toHaveBeenCalledTimes(2);
  });

  it("calls notFound() on RecordNotFoundError and NotFoundError", () => {
    expect(() => handleSsrError(new RecordNotFoundError())).toThrow(
      "NEXT_NOT_FOUND",
    );
    expect(notFoundMock).toHaveBeenCalledTimes(1);

    expect(() => handleSsrError(new NotFoundError())).toThrow("NEXT_NOT_FOUND");
    expect(notFoundMock).toHaveBeenCalledTimes(2);
  });

  it("re-throws other domain and unexpected errors unchanged", () => {
    const denied = new AccessDeniedError({ groupId: "grp-1" });
    expect(() => handleSsrError(denied)).toThrow(denied);

    const dbErr = new DatabaseOperationError();
    expect(() => handleSsrError(dbErr)).toThrow(dbErr);

    const unexpected = new Error("unexpected");
    expect(() => handleSsrError(unexpected)).toThrow(unexpected);

    expect(redirectMock).not.toHaveBeenCalled();
    expect(notFoundMock).not.toHaveBeenCalled();
  });
});
