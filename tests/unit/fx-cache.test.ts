import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FX_RATE_SOURCE } from "@/types/fx";

let fxService: (typeof import("@/services/fx.service"))["fxService"];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("fxService caching", () => {
  beforeEach(async () => {
    vi.resetModules();
    ({ fxService } = await import("@/services/fx.service"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("caches live FX rates and refetches after TTL expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00.000Z"));

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ rates: { EUR: 0.92 } }))
      .mockResolvedValueOnce(jsonResponse({ rates: { EUR: 0.94 } }));

    const first = await fxService.getRate({ from: "USD", to: "EUR" });
    expect(first.source).toBe(FX_RATE_SOURCE.API);
    expect(first.rate).toBe(0.92);

    const cached = await fxService.getRate({ from: "USD", to: "EUR" });
    expect(cached.source).toBe(FX_RATE_SOURCE.CACHE);
    expect(cached.rate).toBe(0.92);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5 * 60 * 1000 + 1);

    const refetched = await fxService.getRate({ from: "USD", to: "EUR" });
    expect(refetched.source).toBe(FX_RATE_SOURCE.API);
    expect(refetched.rate).toBe(0.94);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("deduplicates concurrent in-flight FX requests", async () => {
    let resolveFetch: ((res: Response) => void) | null = null;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = fxService.getRate({ from: "USD", to: "IDR" });
    const p2 = fxService.getRate({ from: "USD", to: "IDR" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    resolveFetch!(jsonResponse({ rates: { IDR: 15800 } }));
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1.rate).toBe(15800);
    expect(r2.rate).toBe(15800);
  });
});
