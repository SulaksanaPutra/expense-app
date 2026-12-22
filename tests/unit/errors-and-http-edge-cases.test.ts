import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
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
  ValidationError,
  isAppError,
} from "@/lib/errors";
import {
  DOMAIN_ERROR_HTTP_MAP,
  LEGACY_ERROR_HTTP_MAP,
  mapDomainErrorToHttp,
} from "@/lib/errors/http";
import {
  translatePostgresError,
  wrapSupabaseClient,
} from "@/lib/supabase/wrapper";
import {
  HttpRequestError,
  fetchJson,
  fetchJsonOrEmptyList,
  fetchJsonOrNull,
  extractApiErrorMessage,
  parseJsonSafe,
} from "@/utils/http";

interface SupabasePayload {
  data: unknown;
  error: {
    code?: string | null;
    message?: string | null;
    details?: string | null;
    hint?: string | null;
  } | null;
  count?: number | null;
}

interface FakeQueryBuilder {
  select: (
    columns?: string,
    options?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ) => FakeQueryBuilder;
  insert: (values: unknown) => FakeQueryBuilder;
  upsert: (values: unknown) => FakeQueryBuilder;
  update: (values: unknown) => FakeQueryBuilder;
  delete: () => FakeQueryBuilder;
  eq: (column: string, value: unknown) => FakeQueryBuilder;
  single: () => FakeQueryBuilder;
  maybeSingle: () => FakeQueryBuilder;
  csv: () => FakeQueryBuilder;
  then: PromiseLike<SupabasePayload>["then"];
}

function createFakeBuilder(payload: SupabasePayload): FakeQueryBuilder {
  const builder: FakeQueryBuilder = {
    select: () => builder,
    insert: () => builder,
    upsert: () => builder,
    update: () => builder,
    delete: () => builder,
    eq: () => builder,
    single: () => builder,
    maybeSingle: () => builder,
    csv: () => builder,
    then: (onFulfilled, onRejected) =>
      Promise.resolve(payload).then(onFulfilled, onRejected),
  };
  return builder;
}

function createFakeSupabaseClient(options: {
  fromPayload?: SupabasePayload;
  rpcPayload?: SupabasePayload;
  tag?: string;
}): {
  tag: string;
  readTag: () => string;
  from: (relation: string) => FakeQueryBuilder;
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
    opts?: { count?: "exact" | "planned" | "estimated"; head?: boolean },
  ) => FakeQueryBuilder;
} {
  const fromPayload: SupabasePayload = options.fromPayload ?? {
    data: [],
    error: null,
  };
  const rpcPayload: SupabasePayload = options.rpcPayload ?? {
    data: null,
    error: null,
  };
  return {
    tag: options.tag ?? "fake-client",
    readTag() {
      return this.tag;
    },
    from: () => createFakeBuilder(fromPayload),
    rpc: () => createFakeBuilder(rpcPayload),
  };
}

async function captureRejectedError(
  promise: Promise<unknown>,
): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("Expected promise to reject, but it resolved");
}

describe("DomainError and AppError hierarchy", () => {
  it("constructs all DomainError subclasses with expected code, name, and details", () => {
    const cases: Array<{
      instance: DomainError;
      expectedName: string;
      expectedCode: string;
    }> = [
      {
        instance: new ServiceNotConfiguredError({ service: "supabase" }),
        expectedName: "ServiceNotConfiguredError",
        expectedCode: DOMAIN_ERROR_CODES.SERVICE_NOT_CONFIGURED,
      },
      {
        instance: new AdminServiceNotConfiguredError(),
        expectedName: "AdminServiceNotConfiguredError",
        expectedCode: DOMAIN_ERROR_CODES.ADMIN_SERVICE_NOT_CONFIGURED,
      },
      {
        instance: new AiServiceUnavailableError(),
        expectedName: "AiServiceUnavailableError",
        expectedCode: DOMAIN_ERROR_CODES.AI_SERVICE_UNAVAILABLE,
      },
      {
        instance: new UnauthenticatedError(),
        expectedName: "UnauthenticatedError",
        expectedCode: DOMAIN_ERROR_CODES.UNAUTHENTICATED,
      },
      {
        instance: new RecordNotFoundError({ id: "exp-1" }),
        expectedName: "RecordNotFoundError",
        expectedCode: DOMAIN_ERROR_CODES.RECORD_NOT_FOUND,
      },
      {
        instance: new DuplicateRecordError(),
        expectedName: "DuplicateRecordError",
        expectedCode: DOMAIN_ERROR_CODES.DUPLICATE_RECORD,
      },
      {
        instance: new ReferenceConflictError(),
        expectedName: "ReferenceConflictError",
        expectedCode: DOMAIN_ERROR_CODES.REFERENCE_CONFLICT,
      },
      {
        instance: new DomainConflictError(),
        expectedName: "DomainConflictError",
        expectedCode: DOMAIN_ERROR_CODES.DOMAIN_CONFLICT,
      },
      {
        instance: new AccessDeniedError(),
        expectedName: "AccessDeniedError",
        expectedCode: DOMAIN_ERROR_CODES.ACCESS_DENIED,
      },
      {
        instance: new DatabaseOperationError(),
        expectedName: "DatabaseOperationError",
        expectedCode: DOMAIN_ERROR_CODES.DATABASE_OPERATION_ERROR,
      },
      {
        instance: new QueryTimeoutError(),
        expectedName: "QueryTimeoutError",
        expectedCode: DOMAIN_ERROR_CODES.QUERY_TIMEOUT,
      },
      {
        instance: new ValidationDomainError({ field: "amount" }),
        expectedName: "ValidationDomainError",
        expectedCode: DOMAIN_ERROR_CODES.VALIDATION_ERROR,
      },
      {
        instance: new RateLimitExceededError({ retryAfterSeconds: 30 }),
        expectedName: "RateLimitExceededError",
        expectedCode: DOMAIN_ERROR_CODES.RATE_LIMIT_EXCEEDED,
      },
    ];

    for (const { instance, expectedName, expectedCode } of cases) {
      expect(instance).toBeInstanceOf(Error);
      expect(instance).toBeInstanceOf(DomainError);
      expect(isAppError(instance)).toBe(false);
      expect(instance.name).toBe(expectedName);
      expect(instance.code).toBe(expectedCode);
      expect(instance.message).toBe(expectedCode);
    }
  });

  it("normalizes AppError message, code, status, and non-object details", () => {
    const codeOnly = new AppError("CUSTOM_CODE", 400);
    expect(isAppError(codeOnly)).toBe(true);
    expect(codeOnly.code).toBe("CUSTOM_CODE");
    expect(codeOnly.message).toBe("CUSTOM_CODE");
    expect(codeOnly.status).toBe(400);
    expect(codeOnly.details).toBeUndefined();

    const withMessageAndObjectDetails = new AppError(
      "Human message",
      422,
      "CUSTOM_422",
      {
        details: { field: "email" },
      },
    );
    expect(withMessageAndObjectDetails.message).toBe("Human message");
    expect(withMessageAndObjectDetails.code).toBe("CUSTOM_422");
    expect(withMessageAndObjectDetails.details).toEqual({ field: "email" });

    for (const primitive of [null, undefined, "raw-string", 123, true]) {
      const err = new AppError("msg", 400, "BAD", { details: primitive });
      expect(err.details).toBeUndefined();
    }
  });

  it("preserves RateLimitError retryAfterSeconds and details precedence", () => {
    const autoDetails = new RateLimitError("Slow down", 45);
    expect(isAppError(autoDetails)).toBe(true);
    expect(autoDetails.retryAfterSeconds).toBe(45);
    expect(autoDetails.details).toEqual({ retryAfterSeconds: 45 });

    const explicitDetails = new RateLimitError(
      "Slow down",
      45,
      "RATE_LIMITED",
      {
        bucket: "ai",
      },
    );
    expect(explicitDetails.retryAfterSeconds).toBe(45);
    expect(explicitDetails.details).toEqual({ bucket: "ai" });

    const noRetry = new RateLimitError("Slow down");
    expect(noRetry.retryAfterSeconds).toBeUndefined();
    expect(noRetry.details).toBeUndefined();
  });
});

describe("mapDomainErrorToHttp", () => {
  it("maps every DOMAIN_ERROR_CODES entry and strips details on 5xx only", () => {
    const allCodes = Object.values(DOMAIN_ERROR_CODES);
    for (const code of allCodes) {
      const expected = DOMAIN_ERROR_HTTP_MAP[code];
      const err = new DomainError(code, { debugInfo: "secret", field: "name" });
      const mapped = mapDomainErrorToHttp(err);

      expect(mapped.status).toBe(expected.status);
      expect(mapped.code).toBe(expected.code);
      expect(mapped.message).toBe(expected.message);
      if (expected.status >= 500) {
        expect(mapped.details).toBeUndefined();
      } else {
        expect(mapped.details).toEqual({ debugInfo: "secret", field: "name" });
      }
    }
  });

  it("maps every LEGACY_ERROR_HTTP_MAP entry and strips details on 5xx only", () => {
    for (const [code, expected] of Object.entries(LEGACY_ERROR_HTTP_MAP)) {
      const err = new AppError("internal detail", undefined, code, {
        details: { hint: "ctx" },
      });
      const mapped = mapDomainErrorToHttp(err);

      expect(mapped.status).toBe(expected.status);
      expect(mapped.code).toBe(expected.code);
      expect(mapped.message).toBe(expected.message);
      if (expected.status >= 500) {
        expect(mapped.details).toBeUndefined();
      } else {
        expect(mapped.details).toEqual({ hint: "ctx" });
      }
    }
  });

  it("is immune to Object.prototype property names in err.code", () => {
    for (const protoKey of [
      "toString",
      "constructor",
      "__proto__",
      "valueOf",
      "hasOwnProperty",
    ]) {
      const mapped = mapDomainErrorToHttp(
        new DomainError(protoKey, { leak: true }),
      );
      expect(mapped).toEqual({
        status: 500,
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      });
    }
  });

  it("maps legacy AppError subclasses with custom codes accurately", () => {
    expect(
      mapDomainErrorToHttp(new ValidationError("Bad input", { field: "x" })),
    ).toEqual({
      status: 400,
      code: "VALIDATION_ERROR",
      message: "Validation failed.",
      details: { field: "x" },
    });

    expect(
      mapDomainErrorToHttp(
        new BadRequestError("Nope", "INVALID_CURSOR", { cursor: "abc" }),
      ),
    ).toEqual({
      status: 400,
      code: "INVALID_CURSOR",
      message: "Bad request.",
      details: { cursor: "abc" },
    });

    expect(
      mapDomainErrorToHttp(new UnauthorizedError("Expired", "TOKEN_EXPIRED")),
    ).toEqual({
      status: 401,
      code: "TOKEN_EXPIRED",
      message: "Authentication required.",
    });

    expect(
      mapDomainErrorToHttp(
        new ForbiddenError("Denied", "GROUP_MEMBER_REQUIRED", {
          groupId: "g1",
        }),
      ),
    ).toEqual({
      status: 403,
      code: "GROUP_MEMBER_REQUIRED",
      message: "Access denied.",
      details: { groupId: "g1" },
    });

    expect(
      mapDomainErrorToHttp(new NotFoundError("Missing", "GROUP_NOT_FOUND")),
    ).toEqual({
      status: 404,
      code: "GROUP_NOT_FOUND",
      message: "Record not found.",
    });

    expect(
      mapDomainErrorToHttp(new ConflictError("Locked", "CYCLE_CLOSED")),
    ).toEqual({
      status: 409,
      code: "CYCLE_CLOSED",
      message: "Operation conflicts with current state.",
    });

    expect(
      mapDomainErrorToHttp(
        new UnprocessableEntityError("Invalid", "UNBALANCED_SPLIT"),
      ),
    ).toEqual({
      status: 422,
      code: "UNBALANCED_SPLIT",
      message: "Unprocessable entity.",
    });

    expect(
      mapDomainErrorToHttp(
        new TooManyRequestsError("Slow", "CUSTOM_THROTTLE", {
          retryAfterSeconds: 12,
        }),
      ),
    ).toEqual({
      status: 429,
      code: "CUSTOM_THROTTLE",
      message: "Too many requests.",
      headers: { "Retry-After": "12" },
      details: { retryAfterSeconds: 12 },
    });

    expect(
      mapDomainErrorToHttp(
        new ServiceUnavailableError("Down", "UPSTREAM_DOWN", { host: "db" }),
      ),
    ).toEqual({
      status: 503,
      code: "INTERNAL_ERROR",
      message: "Service is unavailable.",
    });

    expect(
      mapDomainErrorToHttp(
        new InternalServerError("Crash", "CUSTOM_500", { stack: "secret" }),
      ),
    ).toEqual({
      status: 500,
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    });
  });

  it("rejects non-error HTTP statuses (1xx-3xx) and invalid numbers on AppError", () => {
    const invalidStatuses = [
      0,
      -1,
      99,
      100,
      200,
      204,
      302,
      399,
      600,
      400.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
    ];
    for (const status of invalidStatuses) {
      const mapped = mapDomainErrorToHttp(
        new AppError("Unexpected", status, "CUSTOM_ERR", {
          details: { secret: 1 },
        }),
      );
      expect(mapped).toEqual({
        status: 500,
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      });
    }
  });

  it("uses STATUS_ERROR_MESSAGE_MAP for explicit 503 and 504 AppErrors while masking code and details", () => {
    const mapped503 = mapDomainErrorToHttp(
      new AppError("Redis unreachable", 503, "REDIS_DOWN", {
        details: { host: "10.0.0.1" },
      }),
    );
    expect(mapped503).toEqual({
      status: 503,
      code: "INTERNAL_ERROR",
      message: "Service is unavailable.",
    });

    const mapped504 = mapDomainErrorToHttp(
      new AppError("SQL timeout", 504, "REPORT_TIMEOUT", {
        details: { sql: "SELECT 1" },
      }),
    );
    expect(mapped504).toEqual({
      status: 504,
      code: "INTERNAL_ERROR",
      message:
        "This report query timed out. Try narrowing your date range or filters.",
    });

    const mapped502 = mapDomainErrorToHttp(
      new AppError("Bad gateway", 502, "BAD_GATEWAY"),
    );
    expect(mapped502).toEqual({
      status: 502,
      code: "INTERNAL_ERROR",
      message: "An unexpected error occurred.",
    });
  });

  it("formats Retry-After as RFC 9110 integer delay-seconds and emits it for explicit 429 AppErrors", () => {
    const custom429 = mapDomainErrorToHttp(
      new AppError("Quota exceeded", 429, "AI_QUOTA_EXCEEDED", {
        details: { retryAfterSeconds: 45 },
      }),
    );
    expect(custom429).toEqual({
      status: 429,
      code: "AI_QUOTA_EXCEEDED",
      message: "Too many requests.",
      headers: { "Retry-After": "45" },
      details: { retryAfterSeconds: 45 },
    });

    const fractional = mapDomainErrorToHttp(
      new RateLimitExceededError({ retryAfterSeconds: 1.2 }),
    );
    expect(fractional.headers).toEqual({ "Retry-After": "2" });

    const propPrecedence = mapDomainErrorToHttp(
      new RateLimitError("Slow", 15, "RATE_LIMITED", { retryAfterSeconds: 99 }),
    );
    expect(propPrecedence.headers).toEqual({ "Retry-After": "15" });

    for (const badRetry of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const mapped = mapDomainErrorToHttp(
        new RateLimitExceededError({ retryAfterSeconds: badRetry }),
      );
      expect(mapped.headers).toBeUndefined();
    }
  });

  it("maps non-DomainError values safely to 500 INTERNAL_ERROR", () => {
    const inputs: unknown[] = [
      new Error("raw database credentials"),
      null,
      undefined,
      "RECORD_NOT_FOUND",
      404,
      { code: "RECORD_NOT_FOUND", status: 404 },
    ];
    for (const input of inputs) {
      expect(mapDomainErrorToHttp(input)).toEqual({
        status: 500,
        code: "INTERNAL_ERROR",
        message: "An unexpected error occurred.",
      });
    }
  });
});

describe("translatePostgresError and wrapSupabaseClient", () => {
  it("translates all known Postgres and PostgREST error codes and preserves metadata", () => {
    const cases: Array<{
      code: string | null | undefined;
      expectedClass: new (details?: Record<string, unknown>) => DomainError;
    }> = [
      { code: "PGRST116", expectedClass: RecordNotFoundError },
      { code: "P0002", expectedClass: RecordNotFoundError },
      { code: "23505", expectedClass: DuplicateRecordError },
      { code: "23503", expectedClass: ReferenceConflictError },
      { code: "P0001", expectedClass: DomainConflictError },
      { code: "42501", expectedClass: AccessDeniedError },
      { code: "57014", expectedClass: QueryTimeoutError },
      { code: "22P02", expectedClass: DatabaseOperationError },
      { code: null, expectedClass: DatabaseOperationError },
      { code: undefined, expectedClass: DatabaseOperationError },
    ];

    for (const { code, expectedClass } of cases) {
      const translated = translatePostgresError({
        code,
        message: "pg message",
        details: "pg detail",
        hint: "pg hint",
      });
      expect(translated).toBeInstanceOf(expectedClass);
      expect(translated.details).toEqual({
        ...(code ? { code } : {}),
        detail: "pg detail",
        hint: "pg hint",
        supabaseMessage: "pg message",
      });
    }

    const empty = translatePostgresError({
      code: "",
      message: null,
      details: undefined,
      hint: "",
    });
    expect(empty).toBeInstanceOf(DatabaseOperationError);
    expect(empty.details).toEqual({});
  });

  it("enforces canonical 404 on empty select, single, maybeSingle, and empty-array rpc", async () => {
    const emptySelectClient = wrapSupabaseClient(
      createFakeSupabaseClient({ fromPayload: { data: [], error: null } }),
    );
    await expect(
      emptySelectClient.from("expenses").select("*"),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    const nullSingleClient = wrapSupabaseClient(
      createFakeSupabaseClient({ fromPayload: { data: null, error: null } }),
    );
    await expect(
      nullSingleClient.from("expenses").select("*").eq("id", "1").single(),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
    await expect(
      nullSingleClient.from("expenses").select("*").eq("id", "1").maybeSingle(),
    ).rejects.toBeInstanceOf(RecordNotFoundError);

    const emptyRpcClient = wrapSupabaseClient(
      createFakeSupabaseClient({ rpcPayload: { data: [], error: null } }),
    );
    await expect(
      emptyRpcClient.rpc("get_group_balances", { p_group_id: "g1" }),
    ).rejects.toBeInstanceOf(RecordNotFoundError);
  });

  it("preserves head+count zero results, mutation null results, and falsy rpc scalars", async () => {
    const headCountClient = wrapSupabaseClient(
      createFakeSupabaseClient({
        fromPayload: { data: null, error: null, count: 0 },
      }),
    );
    const headRes = await headCountClient
      .from("expenses")
      .select("*", { count: "exact", head: true })
      .eq("group_id", "g1");
    expect(headRes).toEqual({ data: null, count: 0 });

    const dataWithCountClient = wrapSupabaseClient(
      createFakeSupabaseClient({
        fromPayload: { data: [{ id: "1" }], error: null, count: 10 },
      }),
    );
    const pagedRes = await dataWithCountClient
      .from("expenses")
      .select("*", { count: "exact" });
    expect(pagedRes).toEqual({ data: [{ id: "1" }], count: 10 });

    const deleteClient = wrapSupabaseClient(
      createFakeSupabaseClient({ fromPayload: { data: null, error: null } }),
    );
    const deleteRes = await deleteClient
      .from("expenses")
      .delete()
      .eq("id", "1");
    expect(deleteRes).toBeNull();

    for (const scalar of [0, false, ""]) {
      const rpcClient = wrapSupabaseClient(
        createFakeSupabaseClient({ rpcPayload: { data: scalar, error: null } }),
      );
      const result = await rpcClient.rpc("scalar_fn");
      expect(result).toBe(scalar);
    }
  });

  it("prioritizes Supabase errors over data and supports catch, finally, and non-query client members", async () => {
    const errorClient = wrapSupabaseClient(
      createFakeSupabaseClient({
        fromPayload: {
          data: [{ id: "stale" }],
          error: { code: "23505", message: "duplicate key" },
        },
        tag: "ledger-client",
      }),
    );

    expect(errorClient.tag).toBe("ledger-client");
    expect(errorClient.readTag()).toBe("ledger-client");

    let finallyCalled = false;
    const caught = await errorClient
      .from("expenses")
      .select("*")
      .finally(() => {
        finallyCalled = true;
      })
      .catch((err: unknown) => err);

    expect(finallyCalled).toBe(true);
    expect(caught).toBeInstanceOf(DuplicateRecordError);
  });
});

describe("HTTP client utilities (parseJsonSafe, fetchJson, canonical 404 helpers)", () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    server = createServer((req: IncomingMessage, res: ServerResponse) => {
      const path = req.url ?? "/";

      if (path === "/ok-json") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: true, count: 3 }));
        return;
      }
      if (path === "/ok-false") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("false");
        return;
      }
      if (path === "/ok-zero") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("0");
        return;
      }
      if (path === "/ok-empty-string") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end('""');
        return;
      }
      if (path === "/ok-null") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("null");
        return;
      }
      if (path === "/ok-empty") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("");
        return;
      }
      if (path === "/ok-whitespace") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("   \n\t  ");
        return;
      }
      if (path === "/ok-malformed") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end("{not-valid-json");
        return;
      }
      if (path === "/err-structured") {
        res.writeHead(409, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: "  Duplicate expense  ",
            code: "  DUPLICATE_RECORD  ",
          }),
        );
        return;
      }
      if (path === "/err-blank-fields") {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "   ", code: "" }));
        return;
      }
      if (path === "/err-html") {
        res.writeHead(502, { "Content-Type": "text/html" });
        res.end("<html><body>Bad Gateway</body></html>");
        return;
      }
      if (path === "/err-whitespace") {
        res.writeHead(503, { "Content-Type": "text/plain" });
        res.end("   \n ");
        return;
      }
      if (path === "/404-record-not-found") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            error: "Record not found.",
            code: "RECORD_NOT_FOUND",
          }),
        );
        return;
      }
      if (path === "/404-route-not-found") {
        res.writeHead(404, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "Not found", code: "NOT_FOUND" }));
        return;
      }
      if (path === "/404-bare") {
        res.writeHead(404, { "Content-Type": "text/plain" });
        res.end("");
        return;
      }
      if (path === "/echo-method") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(
          JSON.stringify({
            method: req.method,
            header: req.headers["x-test-header"] ?? null,
          }),
        );
        return;
      }

      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          error: "Unexpected test route",
          code: "INTERNAL_ERROR",
        }),
      );
    });

    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it("constructs HttpRequestError with status, code, details, and cause", () => {
    const cause = new SyntaxError("Unexpected token");
    const details = { code: "PASSKEY_UNSUPPORTED", field: "credential" };
    const err = new HttpRequestError("Failed", 422, {
      code: "DOMAIN_CONFLICT",
      details,
      cause,
    });
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("HttpRequestError");
    expect(err.message).toBe("Failed");
    expect(err.status).toBe(422);
    expect(err.code).toBe("DOMAIN_CONFLICT");
    expect(err.details).toEqual(details);
    expect(err.cause).toBe(cause);
  });

  it("extractApiErrorMessage returns trimmed canonical error string or fallback", () => {
    expect(extractApiErrorMessage({ error: "  Conflict  " }, "Fallback")).toBe(
      "Conflict",
    );
    expect(
      extractApiErrorMessage({ error: { message: "Nested" } }, "Fallback"),
    ).toBe("Fallback");
    expect(extractApiErrorMessage({ error: "   " }, "Fallback")).toBe(
      "Fallback",
    );
    expect(extractApiErrorMessage(null, "Fallback")).toBe("Fallback");
  });

  it("parseJsonSafe returns parsed JSON on valid Response and fallback/null on malformed or empty Response", async () => {
    const valid = new Response(JSON.stringify({ items: [1, 2] }), {
      headers: { "Content-Type": "application/json" },
    });
    expect(
      await parseJsonSafe(valid, { items: [] as number[] }, "test"),
    ).toEqual({
      items: [1, 2],
    });

    const malformed = new Response("{broken", {
      headers: { "Content-Type": "application/json" },
    });
    expect(await parseJsonSafe(malformed, { fallback: true }, "test")).toEqual({
      fallback: true,
    });

    const empty = new Response("", { status: 200 });
    expect(await parseJsonSafe(empty, "default", "test")).toBe("default");

    const invalidNoFallback = new Response("not-json", { status: 500 });
    expect(await parseJsonSafe(invalidNoFallback)).toBeNull();
  });

  it("fetchJson parses objects, falsy JSON primitives, and forwards RequestInit", async () => {
    expect(
      await fetchJson<{ ok: boolean; count: number }>(`${baseUrl}/ok-json`),
    ).toEqual({
      ok: true,
      count: 3,
    });
    expect(await fetchJson<boolean>(`${baseUrl}/ok-false`)).toBe(false);
    expect(await fetchJson<number>(`${baseUrl}/ok-zero`)).toBe(0);
    expect(await fetchJson<string>(`${baseUrl}/ok-empty-string`)).toBe("");

    const echoed = await fetchJson<{ method: string; header: string | null }>(
      `${baseUrl}/echo-method`,
      {
        method: "POST",
        headers: { "x-test-header": "wave24" },
      },
    );
    expect(echoed).toEqual({ method: "POST", header: "wave24" });
  });

  it("fetchJson handles empty, whitespace-only, null, and malformed 200 responses", async () => {
    await expect(fetchJson(`${baseUrl}/ok-empty`)).rejects.toThrow(
      "Empty response from server",
    );
    await expect(fetchJson(`${baseUrl}/ok-whitespace`)).rejects.toThrow(
      "Empty response from server",
    );
    await expect(fetchJson(`${baseUrl}/ok-null`)).rejects.toThrow(
      "Empty response from server",
    );

    const malformedErr = await captureRejectedError(
      fetchJson(`${baseUrl}/ok-malformed`),
    );
    expect(malformedErr).toBeInstanceOf(Error);
    expect(malformedErr).not.toBeInstanceOf(HttpRequestError);
    expect((malformedErr as Error).message).toBe(
      "Invalid JSON response from server",
    );
    expect((malformedErr as Error).cause).toBeInstanceOf(SyntaxError);
  });

  it("fetchJson extracts trimmed error/code on non-2xx and falls back cleanly on blank, HTML, or whitespace bodies", async () => {
    const structured = await captureRejectedError(
      fetchJson(`${baseUrl}/err-structured`),
    );
    expect(structured).toBeInstanceOf(HttpRequestError);
    expect((structured as HttpRequestError).status).toBe(409);
    expect((structured as HttpRequestError).message).toBe("Duplicate expense");
    expect((structured as HttpRequestError).code).toBe("DUPLICATE_RECORD");

    const blank = await captureRejectedError(
      fetchJson(`${baseUrl}/err-blank-fields`),
    );
    expect(blank).toBeInstanceOf(HttpRequestError);
    expect((blank as HttpRequestError).status).toBe(400);
    expect((blank as HttpRequestError).message).toBe("Request failed (400)");
    expect((blank as HttpRequestError).code).toBeUndefined();

    const htmlErr = await captureRejectedError(
      fetchJson(`${baseUrl}/err-html`),
    );
    expect(htmlErr).toBeInstanceOf(HttpRequestError);
    expect((htmlErr as HttpRequestError).status).toBe(502);
    expect((htmlErr as HttpRequestError).message).toBe("Request failed (502)");
    expect((htmlErr as HttpRequestError).cause).toBeInstanceOf(SyntaxError);

    const wsErr = await captureRejectedError(
      fetchJson(`${baseUrl}/err-whitespace`),
    );
    expect(wsErr).toBeInstanceOf(HttpRequestError);
    expect((wsErr as HttpRequestError).status).toBe(503);
    expect((wsErr as HttpRequestError).message).toBe("Request failed (503)");
    expect((wsErr as HttpRequestError).cause).toBeUndefined();
  });

  it("fetchJson honors an already-aborted AbortSignal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      fetchJson(`${baseUrl}/ok-json`, controller.signal),
    ).rejects.toThrow();
  });

  it("fetchJsonOrEmptyList and fetchJsonOrNull distinguish canonical RECORD_NOT_FOUND 404 from route NOT_FOUND 404", async () => {
    expect(
      await fetchJsonOrEmptyList<{ data: string[] }>(
        `${baseUrl}/404-record-not-found`,
      ),
    ).toEqual({ data: [] });
    expect(
      await fetchJsonOrNull<{ id: string }>(`${baseUrl}/404-record-not-found`),
    ).toBeNull();

    expect(
      await fetchJsonOrEmptyList<{ data: string[] }>(`${baseUrl}/404-bare`),
    ).toEqual({
      data: [],
    });
    expect(
      await fetchJsonOrNull<{ id: string }>(`${baseUrl}/404-bare`),
    ).toBeNull();

    const listRoute404 = await captureRejectedError(
      fetchJsonOrEmptyList<{ data: string[] }>(
        `${baseUrl}/404-route-not-found`,
      ),
    );
    expect(listRoute404).toBeInstanceOf(HttpRequestError);
    expect((listRoute404 as HttpRequestError).status).toBe(404);
    expect((listRoute404 as HttpRequestError).code).toBe("NOT_FOUND");

    const nullRoute404 = await captureRejectedError(
      fetchJsonOrNull<{ id: string }>(`${baseUrl}/404-route-not-found`),
    );
    expect(nullRoute404).toBeInstanceOf(HttpRequestError);
    expect((nullRoute404 as HttpRequestError).status).toBe(404);
    expect((nullRoute404 as HttpRequestError).code).toBe("NOT_FOUND");

    await expect(
      fetchJsonOrEmptyList<{ data: string[] }>(`${baseUrl}/err-structured`),
    ).rejects.toBeInstanceOf(HttpRequestError);
    await expect(
      fetchJsonOrNull(`${baseUrl}/err-structured`),
    ).rejects.toBeInstanceOf(HttpRequestError);
    await expect(
      fetchJsonOrEmptyList<{ data: string[] }>(`${baseUrl}/ok-malformed`),
    ).rejects.toThrow("Invalid JSON response from server");
  });
});
