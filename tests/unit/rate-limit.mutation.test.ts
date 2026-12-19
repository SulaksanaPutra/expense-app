import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryTimeoutError } from "@/lib/errors";

const { hasSupabaseAdminEnvMock, createAdminClientMock, rpcMock } = vi.hoisted(
  () => ({
    hasSupabaseAdminEnvMock: vi.fn(),
    createAdminClientMock: vi.fn(),
    rpcMock: vi.fn(),
  }),
);

vi.mock("@/lib/supabase/admin", () => ({
  hasSupabaseAdminEnv: hasSupabaseAdminEnvMock,
  createAdminClient: createAdminClientMock,
}));

import {
  checkRateLimit,
  clearInMemoryRateLimits,
  MAX_IN_MEMORY_BUCKETS,
  resetInMemoryRateLimitsForTests,
} from "@/lib/security/rate-limit";

describe("rate-limit mutation coverage", () => {
  beforeEach(() => {
    resetInMemoryRateLimitsForTests();
    hasSupabaseAdminEnvMock.mockReset();
    createAdminClientMock.mockReset();
    rpcMock.mockReset();
    hasSupabaseAdminEnvMock.mockReturnValue(false);
    createAdminClientMock.mockReturnValue({ rpc: rpcMock });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("clears in-memory buckets via clearInMemoryRateLimits", async () => {
    const first = await checkRateLimit({
      key: "clear-me",
      limit: 1,
      windowSeconds: 60,
      nowMs: 1_000,
    });
    expect(first.allowed).toBe(true);

    const blocked = await checkRateLimit({
      key: "clear-me",
      limit: 1,
      windowSeconds: 60,
      nowMs: 2_000,
    });
    expect(blocked.allowed).toBe(false);

    clearInMemoryRateLimits();

    const afterClear = await checkRateLimit({
      key: "clear-me",
      limit: 1,
      windowSeconds: 60,
      nowMs: 2_500,
    });
    expect(afterClear.allowed).toBe(true);
  });

  it("evicts the oldest bucket when inMemoryBuckets reaches MAX_IN_MEMORY_BUCKETS", async () => {
    const oldestKey = "oldest-bucket-key";
    await checkRateLimit({
      key: oldestKey,
      limit: 1,
      windowSeconds: 60,
      nowMs: 1_000,
    });

    for (let i = 0; i < MAX_IN_MEMORY_BUCKETS - 1; i += 1) {
      await checkRateLimit({
        key: `pad:${i}`,
        limit: 5,
        windowSeconds: 60,
        nowMs: 1_000,
      });
    }

    // Adding one more unique key should evict oldestKey
    await checkRateLimit({
      key: "trigger-eviction",
      limit: 5,
      windowSeconds: 60,
      nowMs: 2_000,
    });

    // oldestKey was evicted, so it must be allowed again
    const afterEviction = await checkRateLimit({
      key: oldestKey,
      limit: 1,
      windowSeconds: 60,
      nowMs: 2_500,
    });
    expect(afterEviction.allowed).toBe(true);
  });

  it("uses Supabase RPC in non-test environments when admin env is set and normalizes key to lowercase", async () => {
    vi.stubEnv("NODE_ENV", "production");
    hasSupabaseAdminEnvMock.mockReturnValue(true);
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");

    rpcMock.mockResolvedValueOnce({
      data: [{ allowed: true, remaining: 9, retry_after_seconds: 0 }],
      error: null,
    });

    const res = await checkRateLimit({
      key: "  API:User@Example.COM  ",
      limit: 10,
      windowSeconds: 60,
    });

    expect(res).toEqual({
      allowed: true,
      remaining: 9,
      retryAfterSeconds: 0,
      backend: "supabase",
    });
    expect(rpcMock).toHaveBeenCalledWith("consume_rate_limit", {
      p_bucket_key: "api:user@example.com",
      p_limit: 10,
      p_window_seconds: 60,
    });
    expect(clearTimeoutSpy).toHaveBeenCalled();
  });

  it("supports non-array Supabase RPC row responses and treats NaN nowMs as no custom timestamp", async () => {
    vi.stubEnv("NODE_ENV", "production");
    hasSupabaseAdminEnvMock.mockReturnValue(true);
    rpcMock.mockResolvedValueOnce({
      data: { allowed: false, remaining: 0, retry_after_seconds: 17 },
      error: null,
    });

    const res = await checkRateLimit({
      key: "auth:ip:1.2.3.4",
      limit: 5,
      windowSeconds: 60,
      nowMs: Number.NaN,
    });

    expect(res).toEqual({
      allowed: false,
      remaining: 0,
      retryAfterSeconds: 17,
      backend: "supabase",
    });
    expect(createAdminClientMock).toHaveBeenCalledTimes(1);
  });

  it("skips Supabase RPC when custom finite nowMs is passed, NODE_ENV is test, or admin env is missing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    hasSupabaseAdminEnvMock.mockReturnValue(true);

    const withNowMs = await checkRateLimit({
      key: "skip-nowms",
      limit: 5,
      windowSeconds: 60,
      nowMs: 5_000,
    });
    expect(withNowMs.backend).toBe("memory");
    expect(createAdminClientMock).not.toHaveBeenCalled();

    vi.stubEnv("NODE_ENV", "test");
    const inTestEnv = await checkRateLimit({
      key: "skip-test",
      limit: 5,
      windowSeconds: 60,
    });
    expect(inTestEnv.backend).toBe("memory");
    expect(createAdminClientMock).not.toHaveBeenCalled();

    vi.stubEnv("NODE_ENV", "production");
    hasSupabaseAdminEnvMock.mockReturnValue(false);
    const noAdminEnv = await checkRateLimit({
      key: "skip-no-admin",
      limit: 5,
      windowSeconds: 60,
    });
    expect(noAdminEnv.backend).toBe("memory");
    expect(createAdminClientMock).not.toHaveBeenCalled();
  });

  it("falls back to memory when Supabase RPC returns an error, null data, or malformed row", async () => {
    vi.stubEnv("NODE_ENV", "production");
    hasSupabaseAdminEnvMock.mockReturnValue(true);

    const badResponses = [
      {
        data: [{ allowed: true, remaining: 1, retry_after_seconds: 0 }],
        error: { message: "rpc error" },
      },
      { data: null, error: null },
      { data: [], error: null },
      {
        data: [{ allowed: "yes", remaining: 1, retry_after_seconds: 0 }],
        error: null,
      },
      {
        data: [{ allowed: true, remaining: "1", retry_after_seconds: 0 }],
        error: null,
      },
      {
        data: [{ allowed: true, remaining: 1, retry_after_seconds: "0" }],
        error: null,
      },
    ];

    for (let i = 0; i < badResponses.length; i += 1) {
      rpcMock.mockResolvedValueOnce(badResponses[i]);
      const res = await checkRateLimit({
        key: `fallback-case-${i}`,
        limit: 5,
        windowSeconds: 60,
      });
      expect(res.backend).toBe("memory");
      expect(res.allowed).toBe(true);
    }
  });

  it("warns and falls back to memory when Supabase RPC rejects or times out", async () => {
    vi.stubEnv("NODE_ENV", "production");
    hasSupabaseAdminEnvMock.mockReturnValue(true);
    const warnSpy = vi
      .spyOn(console, "warn")
      .mockImplementation(() => undefined);

    const err = new Error("network down");
    rpcMock.mockRejectedValueOnce(err);
    const rejectedRes = await checkRateLimit({
      key: "rpc-reject",
      limit: 5,
      windowSeconds: 60,
    });
    expect(rejectedRes.backend).toBe("memory");
    expect(warnSpy).toHaveBeenCalledWith("[rate-limit] RPC fallback", err);

    warnSpy.mockClear();
    vi.useFakeTimers();
    rpcMock.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve({ data: null, error: null }), 2_000);
        }),
    );

    const pending = checkRateLimit({
      key: "rpc-timeout",
      limit: 5,
      windowSeconds: 60,
    });
    await vi.advanceTimersByTimeAsync(2_500);
    const timeoutRes = await pending;

    expect(timeoutRes.backend).toBe("memory");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const [prefix, loggedErr] = warnSpy.mock.calls[0] ?? [];
    expect(prefix).toBe("[rate-limit] RPC fallback");
    expect(loggedErr).toBeInstanceOf(QueryTimeoutError);
    expect((loggedErr as QueryTimeoutError).details).toEqual({ code: 
      "RATE_LIMIT_RPC_TIMEOUT",
     });
  });
});
