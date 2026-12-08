import { OpenAPIHono, createRoute, z } from "@hono/zod-openapi";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getUserMock } = vi.hoisted(() => ({
  getUserMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn(async () => ({
    auth: {
      getUser: getUserMock,
    },
  })),
}));

import {
  buildPaginationMeta,
  DEFAULT_PAGE_SIZE,
  MAX_PAGE_SIZE,
  paginateItems,
} from "@/controllers/pagination";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";
import { app, getOpenApiSpec } from "@/routes";
import { resetReadyProbeCacheForTests } from "@/routes/health.routes";
import {
  ApiHttpError,
  createUserRateLimitMiddleware,
  formatApiErrorResponse,
  zodValidationDefaultHook,
} from "@/routes/middleware";

describe("Hono Foundation & Pagination", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    getUserMock.mockReset();
    resetInMemoryRateLimitsForTests();
    resetReadyProbeCacheForTests();
  });

  afterEach(() => {
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
    globalThis.fetch = originalFetch;
  });

  it("serves /api/health and /api/ready via Hono app.request", async () => {
    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get("cache-control")).toBe("no-store");
    const healthBody = (await healthRes.json()) as {
      ok: boolean;
      status: string;
    };
    expect(healthBody.ok).toBe(true);
    expect(healthBody.status).toBe("ok");

    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    const readyMissing = await app.request("/api/ready");
    expect(readyMissing.status).toBe(503);

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    globalThis.fetch = vi.fn(
      async () => new Response("{}", { status: 200 }),
    ) as typeof fetch;

    const readyOk = await app.request("/api/ready");
    expect(readyOk.status).toBe(200);
  });

  it("generates an OpenAPI 3.1.0 document containing health and ready paths", () => {
    const doc = getOpenApiSpec();
    expect(doc.openapi).toBe("3.1.0");
    expect(doc.paths).toBeDefined();
    expect(doc.paths?.["/api/health"]?.get).toBeDefined();
    expect(doc.paths?.["/api/ready"]?.get).toBeDefined();
  });

  it("returns 404 NOT_FOUND for unknown /api routes", async () => {
    const res = await app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string; code?: string };
    expect(body.code).toBe("NOT_FOUND");
  });

  it("formats Zod validation errors as 400 VALIDATION_ERROR via defaultHook", async () => {
    const testApp = new OpenAPIHono({
      defaultHook: zodValidationDefaultHook,
    });

    const route = createRoute({
      method: "post",
      path: "/items",
      request: {
        body: {
          content: {
            "application/json": {
              schema: z.object({
                amountCents: z.number().int().positive(),
              }),
            },
          },
        },
      },
      responses: {
        200: {
          description: "OK",
          content: {
            "application/json": {
              schema: z.object({ ok: z.boolean() }),
            },
          },
        },
      },
    });

    testApp.openapi(route, (c) => c.json({ ok: true }, 200));

    const res = await testApp.request("/items", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents: -5 }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      code: string;
      details: { issues: Array<{ path: string; message: string }> };
    };
    expect(body.code).toBe("VALIDATION_ERROR");
    expect(Array.isArray(body.details.issues)).toBe(true);
    expect(body.details.issues[0]?.path).toBe("amountCents");
  });

  it("enforces per-user rate limit middleware with 429 RATE_LIMITED and Retry-After", async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
    getUserMock.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });

    const testApp = new OpenAPIHono();
    testApp.use(
      "/limited",
      createUserRateLimitMiddleware({
        prefix: "test-limit",
        limit: 1,
        windowSeconds: 60,
      }),
    );
    testApp.get("/limited", (c) => c.json({ ok: true }, 200));

    const first = await testApp.request("/limited");
    expect(first.status).toBe(200);

    const second = await testApp.request("/limited");
    expect(second.status).toBe(429);
    expect(Number(second.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
    const body = (await second.json()) as { error: string; code: string };
    expect(body.code).toBe("RATE_LIMITED");
  });

  it("handles ApiHttpError and unexpected errors in global onError", async () => {
    const testApp = new OpenAPIHono();
    testApp.onError((err, c) => formatApiErrorResponse(c, err));
    testApp.get("/boom", () => {
      throw new Error("Database crashed");
    });
    testApp.get("/forbidden", () => {
      throw new ApiHttpError("Forbidden action", 403, "FORBIDDEN");
    });

    const boomRes = await testApp.request("/boom");
    expect(boomRes.status).toBe(500);
    const boomBody = (await boomRes.json()) as { error: string; code: string };
    expect(boomBody).toEqual({
      error: "Database crashed",
      code: "INTERNAL_ERROR",
    });

    const forbiddenRes = await testApp.request("/forbidden");
    expect(forbiddenRes.status).toBe(403);
    const forbiddenBody = (await forbiddenRes.json()) as {
      error: string;
      code: string;
    };
    expect(forbiddenBody).toEqual({
      error: "Forbidden action",
      code: "FORBIDDEN",
    });
  });

  it("builds PaginationMeta and slices items across edge cases", () => {
    const empty = paginateItems([]);
    expect(empty).toEqual({
      items: [],
      pagination: {
        page: 1,
        pageSize: DEFAULT_PAGE_SIZE,
        totalItems: 0,
        totalPages: 1,
        hasNextPage: false,
        hasPreviousPage: false,
      },
    });

    const items = Array.from({ length: 25 }, (_, i) => i + 1);
    const page2 = paginateItems(items, { page: 2, pageSize: 10 });
    expect(page2.items).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(page2.pagination).toEqual({
      page: 2,
      pageSize: 10,
      totalItems: 25,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true,
    });

    const outOfRange = paginateItems(items, { page: 99, pageSize: 10 });
    expect(outOfRange.items).toEqual([21, 22, 23, 24, 25]);
    expect(outOfRange.pagination.page).toBe(3);
    expect(outOfRange.pagination.hasNextPage).toBe(false);
    expect(outOfRange.pagination.hasPreviousPage).toBe(true);

    const clampedSize = buildPaginationMeta(500, 0, 9999);
    expect(clampedSize.page).toBe(1);
    expect(clampedSize.pageSize).toBe(MAX_PAGE_SIZE);
    expect(clampedSize.totalPages).toBe(5);
  });
});
