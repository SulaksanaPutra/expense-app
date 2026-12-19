import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MockInstance } from "vitest";
import {
  COMMON_FETCH_CACHE,
  COMMON_HEALTH_LOG_EVENT,
  COMMON_HEALTH_PROBE,
  COMMON_HTTP_METHOD,
  HEALTH_STATUS,
} from "@/types";

const { hasSupabaseEnvMock } = vi.hoisted(() => ({
  hasSupabaseEnvMock: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({
  hasSupabaseEnv: hasSupabaseEnvMock,
}));

import { healthService } from "@/services/health.service";

const originalEnv = { ...process.env };
let fetchSpy: MockInstance<typeof globalThis.fetch>;

beforeEach(() => {
  vi.clearAllMocks();
  hasSupabaseEnvMock.mockReturnValue(true);
  fetchSpy = vi.spyOn(globalThis, "fetch");
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  process.env = { ...originalEnv };
});

describe("healthService mutation coverage", () => {
  it("returns missing/skipped when Supabase env is unconfigured", async () => {
    hasSupabaseEnvMock.mockReturnValue(false);
    const res = await healthService.checkReadiness();
    expect(res.ready).toBe(false);
    expect(res.dbReachable).toBe(false);
    expect(res.checks).toEqual({
      env: HEALTH_STATUS.MISSING,
      supabase: HEALTH_STATUS.SKIPPED,
    });
    expect(typeof res.timestamp).toBe("string");
  });

  it("probes auth and rest endpoints with trailing slash stripped, Bearer header for JWT keys, and caches for 2000ms", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:00:00.000Z"));

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-jwt.supabase.co///";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "part1.part2.part3";

    const cancelMock = vi.fn().mockResolvedValue(undefined);
    fetchSpy.mockImplementation(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        body: { cancel: cancelMock },
      } as unknown as Response),
    );

    const [first, concurrent] = await Promise.all([
      healthService.checkReadiness(),
      healthService.checkReadiness(),
    ]);
    expect(first.ready).toBe(true);
    expect(concurrent).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy).toHaveBeenNthCalledWith(
      1,
      "https://proj-jwt.supabase.co" + COMMON_HEALTH_PROBE.AUTH_HEALTH_PATH,
      expect.objectContaining({
        method: COMMON_HTTP_METHOD.GET,
        headers: { apikey: "part1.part2.part3" },
        cache: COMMON_FETCH_CACHE.NO_STORE,
      }),
    );
    expect(fetchSpy).toHaveBeenNthCalledWith(
      2,
      "https://proj-jwt.supabase.co" + COMMON_HEALTH_PROBE.REST_ROOT_PATH,
      expect.objectContaining({
        method: COMMON_HTTP_METHOD.HEAD,
        headers: {
          apikey: "part1.part2.part3",
          Authorization:
            COMMON_HEALTH_PROBE.BEARER_PREFIX + "part1.part2.part3",
        },
        cache: COMMON_FETCH_CACHE.NO_STORE,
      }),
    );
    expect(cancelMock).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1999);
    const cached = await healthService.checkReadiness();
    expect(cached).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(1);
    await healthService.checkReadiness();
    expect(fetchSpy).toHaveBeenCalledTimes(4);

    // Changing Supabase URL or anon key invalidates cache immediately within TTL
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "different.jwt.key";
    await healthService.checkReadiness();
    expect(fetchSpy).toHaveBeenCalledTimes(6);

    // clearTimeout is called in finally when probe completes
    const clearTimeoutSpy = vi.spyOn(globalThis, "clearTimeout");
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-clear.supabase.co";
    await healthService.checkReadiness();
    expect(clearTimeoutSpy).toHaveBeenCalled();

    // Timeout abort callback aborts the in-flight probe cleanly
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-abort.supabase.co";
    fetchSpy.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new Error("aborted"));
          });
        }),
    );
    const abortPromise = healthService.checkReadiness();
    await vi.advanceTimersByTimeAsync(10_000);
    const abortRes = await abortPromise;
    expect(abortRes.ready).toBe(false);
    expect(abortRes.dbReachable).toBe(false);
  });

  it("omits Authorization header for non-JWT anon keys and accepts 401/403/404/405 REST statuses while rejecting 500 or auth failure", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:10:00.000Z"));

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-nonjwt.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "sb_publishable_key";

    for (const status of [401, 403, 404, 405]) {
      vi.advanceTimersByTime(3000);
      fetchSpy.mockReset();
      fetchSpy
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          body: null,
        } as Response)
        .mockResolvedValueOnce({
          ok: false,
          status,
          body: null,
        } as Response);

      const res = await healthService.checkReadiness();
      expect(res.ready).toBe(true);
      expect(res.dbReachable).toBe(true);
      expect(res.checks).toEqual({
        env: HEALTH_STATUS.OK,
        supabase: HEALTH_STATUS.OK,
      });
      const restInit = fetchSpy.mock.calls[1]?.[1] as RequestInit;
      expect(restInit.headers).toEqual({ apikey: "sb_publishable_key" });
    }

    vi.advanceTimersByTime(3000);
    fetchSpy.mockReset();
    fetchSpy
      .mockResolvedValueOnce({ ok: true, status: 200, body: null } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
        body: null,
      } as Response);
    const restFail = await healthService.checkReadiness();
    expect(restFail.ready).toBe(false);
    expect(restFail.dbReachable).toBe(false);
    expect(restFail.checks).toEqual({
      env: HEALTH_STATUS.OK,
      supabase: HEALTH_STATUS.ERROR,
    });

    vi.advanceTimersByTime(3000);
    fetchSpy.mockReset();
    fetchSpy
      .mockResolvedValueOnce({ ok: false, status: 500, body: null } as Response)
      .mockResolvedValueOnce({ ok: true, status: 200, body: null } as Response);
    const authFail = await healthService.checkReadiness();
    expect(authFail.ready).toBe(false);
    expect(authFail.checks).toEqual({
      env: HEALTH_STATUS.OK,
      supabase: HEALTH_STATUS.ERROR,
    });
  });

  it("logs stderr JSON on body.cancel failure and fetch rejection (Error and non-Error)", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T12:20:00.000Z"));
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://proj-err.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "nonjwt-key";

    const stderrSpy = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);

    fetchSpy
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { cancel: vi.fn().mockRejectedValue(new Error("cancel boom")) },
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { cancel: vi.fn().mockRejectedValue("cancel str") },
      } as unknown as Response);

    const okRes = await healthService.checkReadiness();
    expect(okRes.ready).toBe(true);
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining(COMMON_HEALTH_LOG_EVENT.CANCEL_BODY_FAILED),
    );
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("cancel boom"),
    );
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("cancel str"),
    );

    vi.advanceTimersByTime(3000);
    fetchSpy.mockRejectedValueOnce(new Error("net down"));
    const errRes1 = await healthService.checkReadiness();
    expect(errRes1.ready).toBe(false);
    expect(errRes1.dbReachable).toBe(false);
    expect(errRes1.checks).toEqual({
      env: HEALTH_STATUS.OK,
      supabase: HEALTH_STATUS.ERROR,
    });
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining(COMMON_HEALTH_LOG_EVENT.PROBE_FAILED),
    );
    expect(stderrSpy).toHaveBeenCalledWith(expect.stringContaining("net down"));

    vi.advanceTimersByTime(3000);
    fetchSpy.mockRejectedValueOnce("raw failure");
    const errRes2 = await healthService.checkReadiness();
    expect(errRes2.ready).toBe(false);
    expect(stderrSpy).toHaveBeenCalledWith(
      expect.stringContaining("raw failure"),
    );
  });
});
