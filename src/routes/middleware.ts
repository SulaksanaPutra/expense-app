import type { Context, MiddlewareHandler } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { HTTPException } from "hono/http-exception";
import type { ZodError } from "zod";
import type { ApiErrorResponse } from "@/dto/common";
import { checkRateLimit } from "@/lib/security/rate-limit";
import { resolveRateLimitActorKey } from "@/services/session.service";

export interface ValidationIssueDetail {
  path: string;
  message: string;
  code: string;
}

export class ApiHttpError extends Error {
  public readonly status: ContentfulStatusCode;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(
    message: string,
    status: ContentfulStatusCode = 500,
    code = "INTERNAL_ERROR",
    details?: unknown,
  ) {
    super(message);
    this.name = "ApiHttpError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function jsonError(
  c: Context,
  error: string,
  status: ContentfulStatusCode = 400,
  options?: {
    code?: string;
    details?: unknown;
    headers?: Record<string, string>;
  },
): Response {
  const body: ApiErrorResponse = {
    error,
    ...(options?.code ? { code: options.code } : {}),
    ...(options?.details !== undefined ? { details: options.details } : {}),
  };

  if (options?.headers) {
    for (const [key, value] of Object.entries(options.headers)) {
      c.header(key, value);
    }
  }

  return c.json(body, status);
}

export function formatApiErrorResponse(c: Context, err: unknown): Response {
  if (err instanceof ApiHttpError) {
    return jsonError(c, err.message, err.status, {
      code: err.code,
      details: err.details,
    });
  }

  if (err instanceof HTTPException) {
    const status = err.status as ContentfulStatusCode;
    return jsonError(
      c,
      err.message || "Request failed.",
      status,
      {
        code: status === 400 ? "BAD_REQUEST" : "HTTP_ERROR",
      },
    );
  }

  const message =
    err instanceof Error && err.message
      ? err.message
      : "An unexpected error occurred.";

  return jsonError(c, message, 500, {
    code: "INTERNAL_ERROR",
  });
}

export function zodValidationDefaultHook(
  result:
    | { success: true; data: unknown }
    | { success: false; error: ZodError },
  c: Context,
): Response | void {
  if (result.success) {
    return;
  }

  const issues: ValidationIssueDetail[] = result.error.issues.map((issue) => ({
    path: issue.path.map(String).join("."),
    message: issue.message,
    code: issue.code,
  }));

  const firstMessage =
    issues[0]?.message || "Request validation failed.";

  return jsonError(c, firstMessage, 400, {
    code: "VALIDATION_ERROR",
    details: { issues },
  });
}

export interface RateLimitMiddlewareOptions {
  prefix: string;
  limit: number;
  windowSeconds: number;
  message?: string;
}

export function createUserRateLimitMiddleware(
  options: RateLimitMiddlewareOptions,
): MiddlewareHandler {
  return async (c, next): Promise<Response | void> => {
    const actorKey = await resolveRateLimitActorKey();
    const fallbackIp =
      c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ||
      c.req.header("x-real-ip")?.trim() ||
      "anonymous";
    const resolvedKey =
      actorKey !== "anonymous" ? actorKey : `ip:${fallbackIp}`;

    const result = await checkRateLimit({
      key: `${options.prefix}:${resolvedKey}`,
      limit: options.limit,
      windowSeconds: options.windowSeconds,
    });

    if (!result.allowed) {
      return jsonError(
        c,
        options.message ?? "Too many requests. Please try again shortly.",
        429,
        {
          code: "RATE_LIMITED",
          details: { retryAfterSeconds: result.retryAfterSeconds },
          headers: {
            "Retry-After": String(result.retryAfterSeconds),
          },
        },
      );
    }

    await next();
  };
}
