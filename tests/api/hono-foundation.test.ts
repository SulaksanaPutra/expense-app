import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  getUserMock,
  fxGetRateMock,
  authSendMagicLinkMock,
  processReportOutboxBatchAtomicMock,
  expenseReportsListMock,
} = vi.hoisted(() => ({
  getUserMock: vi.fn(),
  fxGetRateMock: vi.fn(),
  authSendMagicLinkMock: vi.fn(),
  processReportOutboxBatchAtomicMock: vi.fn(),
  expenseReportsListMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => {
  const makeQueryBuilder = (rows: unknown[]) => {
    const builder: Record<string, unknown> = {};
    for (const method of ["select", "eq", "neq", "in", "is", "order", "limit", "range", "single", "maybeSingle"]) {
      builder[method] = vi.fn(() => builder);
    }
    builder.then = (
      onFulfilled?: (v: unknown) => unknown,
      onRejected?: (r: unknown) => unknown,
    ) => Promise.resolve(rows).then(onFulfilled, onRejected);
    return builder;
  };
  const client = {
    auth: {
      getUser: getUserMock,
    },
    from: vi.fn((table: string) => {
      if (table === "group_members") {
        return makeQueryBuilder([
          {
            group_id: "22222222-2222-4222-8222-222222222222",
            user_id: "11111111-1111-4111-8111-111111111111",
            role: "ADMIN",
            status: "ACTIVE",
            share_percentage: 100,
            share_units: 1,
            joined_at: "2026-12-01T00:00:00.000Z",
          },
        ]);
      }
      return makeQueryBuilder([]);
    }),
  };
  return {
    createClient: vi.fn(async () => client),
    createWrappedClient: vi.fn(async () => client),
  };
});

vi.mock("@/services/fx.service", () => ({
  fxService: {
    getRate: fxGetRateMock,
  },
}));

vi.mock("@/services/auth.service", () => ({
  authService: {
    sendMagicLink: authSendMagicLinkMock,
  },
}));

vi.mock("@/services/report-outbox.service", () => ({
  reportOutboxService: {
    processBatchAtomic: processReportOutboxBatchAtomicMock,
  },
}));

vi.mock("@/services/expense-reports.service", () => ({
  expenseReportsService: {
    list: expenseReportsListMock,
  },
}));

import {
  AccessDeniedError,
  DomainConflictError,
  RateLimitExceededError,
  RecordNotFoundError,
} from "@/lib/errors";
import { resetReadyProbeCacheForTests } from "@/lib/health/probe-cache";
import { resetInMemoryRateLimitsForTests } from "@/lib/security/rate-limit";
import { app } from "@/app/api/[[...route]]/route";

describe("Hono Flat REST Router, Error Mapping & Rate Limits", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalCronSecret = process.env.CRON_SECRET;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    getUserMock.mockReset();
    fxGetRateMock.mockReset();
    authSendMagicLinkMock.mockReset();
    processReportOutboxBatchAtomicMock.mockReset();
    expenseReportsListMock.mockReset();
    getUserMock.mockResolvedValue({ data: { user: null }, error: null });
    resetInMemoryRateLimitsForTests();
    resetReadyProbeCacheForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    else process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    if (originalAnon === undefined)
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalAnon;
    if (originalCronSecret === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = originalCronSecret;
    globalThis.fetch = originalFetch;
  });

  it("serves /api/health and /api/ready with 200 vs 503", async () => {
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

  it("returns 404 NOT_FOUND for unknown /api routes and deleted legacy routes", async () => {
    const missingRes = await app.request("/api/does-not-exist");
    expect(missingRes.status).toBe(404);
    expect(await missingRes.json()).toEqual({
      error: "Not found",
      code: "NOT_FOUND",
    });

    const dashboardRes = await app.request("/api/dashboard");
    expect(dashboardRes.status).toBe(404);

    const settingsReportRes = await app.request("/api/settings/report");
    expect(settingsReportRes.status).toBe(404);
  });

  it("maps ValidationError and malformed JSON to 400 VALIDATION_ERROR", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });

    const zodRes = await app.request("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents: -5 }),
    });
    expect(zodRes.status).toBe(400);
    const zodBody = (await zodRes.json()) as { code: string };
    expect(zodBody.code).toBe("VALIDATION_ERROR");

    const badJsonRes = await app.request("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{not-json",
    });
    expect(badJsonRes.status).toBe(400);
    const badJsonBody = (await badJsonRes.json()) as { code: string };
    expect(badJsonBody.code).toBe("VALIDATION_ERROR");
  });

  it("maps DomainError subclasses and redacts unexpected 500 errors", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });
    fxGetRateMock.mockRejectedValueOnce(new RecordNotFoundError());
    const notFoundRes = await app.request("/api/fx?from=USD&to=EUR");
    expect(notFoundRes.status).toBe(404);
    expect(await notFoundRes.json()).toEqual({
      error: "Record not found.",
      code: "RECORD_NOT_FOUND",
    });

    fxGetRateMock.mockRejectedValueOnce(new AccessDeniedError());
    const deniedRes = await app.request("/api/fx?from=USD&to=EUR");
    expect(deniedRes.status).toBe(403);
    expect(await deniedRes.json()).toEqual({
      error: "Access denied.",
      code: "ACCESS_DENIED",
    });

    fxGetRateMock.mockRejectedValueOnce(new DomainConflictError());
    const conflictRes = await app.request("/api/fx?from=USD&to=EUR");
    expect(conflictRes.status).toBe(409);
    expect(await conflictRes.json()).toEqual({
      error: "Operation conflicts with current domain state.",
      code: "DOMAIN_CONFLICT",
    });

    fxGetRateMock.mockRejectedValueOnce(
      new RateLimitExceededError({ retryAfterSeconds: 42 }),
    );
    const rateRes = await app.request("/api/fx?from=USD&to=EUR");
    expect(rateRes.status).toBe(429);
    expect(rateRes.headers.get("retry-after")).toBe("42");
    expect(await rateRes.json()).toEqual({
      error: "Too many requests.",
      code: "RATE_LIMIT_EXCEEDED",
      details: { retryAfterSeconds: 42 },
    });

    fxGetRateMock.mockRejectedValueOnce(
      new Error("postgres://user:secret@db.internal:5432/prod"),
    );
    const internalRes = await app.request("/api/fx?from=USD&to=EUR");
    expect(internalRes.status).toBe(500);
    const internalBody = (await internalRes.json()) as {
      error: string;
      code: string;
    };
    expect(internalBody).toEqual({
      error: "An unexpected error occurred.",
      code: "INTERNAL_ERROR",
    });
    expect(internalBody.error).not.toContain("postgres://");
  });

  it("enforces middleware-only rate limits on sensitive routes with Retry-After", async () => {
    authSendMagicLinkMock.mockResolvedValue({
      sent: true,
    });

    for (let i = 0; i < 20; i += 1) {
      const okRes = await app.request("/api/auth/magic-link", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-forwarded-for": "203.0.113.10",
        },
        body: JSON.stringify({ email: "user@example.com" }),
      });
      expect(okRes.status).toBe(200);
    }

    const limitedRes = await app.request("/api/auth/magic-link", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-forwarded-for": "203.0.113.10",
      },
      body: JSON.stringify({ email: "user@example.com" }),
    });
    expect(limitedRes.status).toBe(429);
    expect(Number(limitedRes.headers.get("retry-after"))).toBeGreaterThan(0);
    const limitedBody = (await limitedRes.json()) as { code: string };
    expect(limitedBody.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("serves GET /api/shell for unauthenticated callers", async () => {
    getUserMock.mockResolvedValue({
      data: { user: null },
      error: null,
    });

    const res = await app.request("/api/shell");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      data: {
        user: null,
        groups: [],
        notifications: [],
      },
    });
  });

  it("wires POST /api/cron/reports and GET /api/expenses/report", async () => {
    process.env.CRON_SECRET = "test-cron-secret";

    const forbiddenCron = await app.request("/api/cron/reports", {
      method: "POST",
      headers: { Authorization: "Bearer wrong-secret" },
    });
    expect(forbiddenCron.status).toBe(403);

    processReportOutboxBatchAtomicMock.mockResolvedValueOnce({
      claimedCount: 0,
      processedCount: 0,
      failedCount: 0,
      upsertedCount: 0,
      deletedCount: 0,
      lockedCount: 0,
      lastSyncedAt: null,
    });
    const okCron = await app.request("/api/cron/reports", {
      method: "POST",
      headers: {
        Authorization: "Bearer test-cron-secret",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ batchSize: 10 }),
    });
    expect(okCron.status).toBe(200);
    expect(await okCron.json()).toEqual({
      data: {
        claimedCount: 0,
        processedCount: 0,
        failedCount: 0,
        upsertedCount: 0,
        deletedCount: 0,
        lockedCount: 0,
        lastSyncedAt: null,
      },
    });

    getUserMock.mockResolvedValue({
      data: { user: null },
      error: null,
    });
    const unauthReport = await app.request("/api/expenses/report");
    expect(unauthReport.status).toBe(401);

    getUserMock.mockResolvedValue({
      data: { user: { id: "11111111-1111-4111-8111-111111111111" } },
      error: null,
    });
    expenseReportsListMock.mockResolvedValueOnce({
      reports: [],
      totalCount: 0,
      truncated: false,
      limit: 1000,
      lastSyncedAt: null,
    });
    const okReport = await app.request("/api/expenses/report");
    expect(okReport.status).toBe(200);
    expect(await okReport.json()).toEqual({
      data: [],
      meta: {
        truncated: false,
        totalCount: 0,
        limit: 1000,
        lastSyncedAt: null,
      },
    });
  });
});
