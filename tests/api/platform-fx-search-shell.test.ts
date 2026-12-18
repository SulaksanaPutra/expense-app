import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FX_RATE_SOURCE } from "@/types/fx";

const { hasSupabaseEnvMock, getUserIdMock } = vi.hoisted(() => ({
  hasSupabaseEnvMock: vi.fn(),
  getUserIdMock: vi.fn(),
}));

vi.mock("@/lib/auth/guards", () => ({ hasSupabaseEnv: hasSupabaseEnvMock }));
vi.mock("@/lib/auth/session", () => ({
  authSession: { getUserId: getUserIdMock },
}));

import { fxController } from "@/controllers/fx.controller";
import { healthController } from "@/controllers/health.controller";

function stubFetch(mockFn: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", mockFn);
  return mockFn;
}

describe("Platform FX & Health Controllers (ADR-0011)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hasSupabaseEnvMock.mockReturnValue(true);
    getUserIdMock.mockResolvedValue("11111111-1111-4111-8111-111111111111");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  describe("fxController", () => {
    it("returns rate 1 for identical currencies and caches upstream live rates", async () => {
      const same = await fxController.getRate({ from: "usd", to: "USD" });
      expect(same.data).toEqual({
        from: "USD",
        to: "USD",
        rate: 1,
        source: FX_RATE_SOURCE.API,
        isFallback: false,
      });

      const fetchMock = stubFetch(
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ rates: { EUR: 0.921234 } }), {
            status: 200,
          }),
        ),
      );

      const live = await fxController.getRate({ from: "USD", to: "EUR" });
      expect(live.data).toEqual({
        from: "USD",
        to: "EUR",
        rate: 0.921234,
        source: FX_RATE_SOURCE.API,
        isFallback: false,
      });

      const cached = await fxController.getRate({ from: "USD", to: "EUR" });
      expect(cached.data.source).toBe(FX_RATE_SOURCE.CACHE);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("falls back on upstream error", async () => {
      stubFetch(vi.fn().mockRejectedValue(new Error("network down")));
      const fallback = await fxController.getRate({ from: "USD", to: "GBP" });
      expect(fallback.data.isFallback).toBe(true);
      expect(fallback.data.source).toBe(FX_RATE_SOURCE.FALLBACK);
    });
  });

  describe("healthController", () => {
    it("returns liveness and readiness probe statuses with caching", async () => {
      const health = await healthController.get();
      expect(health).toMatchObject({ ok: true, status: "ok" });

      hasSupabaseEnvMock.mockReturnValueOnce(false);
      const missingEnv = await healthController.getReady();
      expect(missingEnv).toEqual({
        ok: false,
        status: "degraded",
        checks: { env: "missing", supabase: "skipped" },
      });

      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-key");
      const fetchMock = stubFetch(
        vi.fn().mockResolvedValue(new Response(null, { status: 200 })),
      );

      const ready = await healthController.getReady();
      expect(ready).toEqual({
        ok: true,
        status: "ready",
        checks: { env: "ok", supabase: "ok" },
      });

      const readyCached = await healthController.getReady();
      expect(readyCached.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });
});
