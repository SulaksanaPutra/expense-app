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
import { app } from "@/app/api/[[...route]]/route";

describe("Hono Foundation & Pagination", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalAnon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    getUserMock.mockReset();
    resetInMemoryRateLimitsForTests();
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

  it("returns 404 NOT_FOUND for unknown /api routes", async () => {
    const res = await app.request("/api/does-not-exist");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { error: string; code?: string };
    expect(body.code).toBe("NOT_FOUND");
  });

  it("formats Zod validation errors as 400 VALIDATION_ERROR", async () => {
    getUserMock.mockResolvedValue({
      data: { user: { id: "user-123" } },
      error: null,
    });

    const res = await app.request("/api/expenses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ amountCents: -5 }),
    });

    expect(res.status).toBe(400);
    const body = (await res.json()) as {
      error: string;
      code: string;
    };
    expect(body.code).toBe("VALIDATION_ERROR");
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
