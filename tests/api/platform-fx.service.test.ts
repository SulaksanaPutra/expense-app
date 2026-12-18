import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FX_RATE_SOURCE } from "@/types/fx";

let fxService: (typeof import("@/services/fx.service"))["fxService"];

function stubFetch(mockFn: ReturnType<typeof vi.fn>) {
  vi.stubGlobal("fetch", mockFn);
  return mockFn;
}

describe("Platform FX Service (ADR-0011)", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.resetModules();
    ({ fxService } = await import("@/services/fx.service"));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("fxService", () => {
    it("returns rate 1 for identical currencies and caches upstream live rates", async () => {
      const same = await fxService.getRate({ from: "usd", to: "USD" });
      expect(same).toEqual({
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

      const live = await fxService.getRate({ from: "USD", to: "EUR" });
      expect(live).toEqual({
        from: "USD",
        to: "EUR",
        rate: 0.921234,
        source: FX_RATE_SOURCE.API,
        isFallback: false,
      });

      const cached = await fxService.getRate({ from: "USD", to: "EUR" });
      expect(cached.source).toBe(FX_RATE_SOURCE.CACHE);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("falls back on upstream error", async () => {
      stubFetch(vi.fn().mockRejectedValue(new Error("network down")));
      const fallback = await fxService.getRate({ from: "USD", to: "GBP" });
      expect(fallback.isFallback).toBe(true);
      expect(fallback.source).toBe(FX_RATE_SOURCE.FALLBACK);
    });
  });
});
