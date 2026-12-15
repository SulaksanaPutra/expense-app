import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let healthService: (typeof import("@/services/health.service"))["healthService"];

describe("healthService readiness cache", () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const originalKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  beforeEach(async () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
    vi.resetModules();
    ({ healthService } = await import("@/services/health.service"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    if (originalUrl === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl;
    }
    if (originalKey === undefined) {
      delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    } else {
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = originalKey;
    }
  });

  it("caches readiness probe results and refetches after TTL expiry", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00.000Z"));

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(async () => new Response(null, { status: 200 }));

    const first = await healthService.checkReadiness();
    expect(first.ready).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const cached = await healthService.checkReadiness();
    expect(cached).toEqual(first);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(2001);

    const refetched = await healthService.checkReadiness();
    expect(refetched.ready).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("deduplicates concurrent in-flight readiness probes", async () => {
    const resolvers: Array<(res: Response) => void> = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const p1 = healthService.checkReadiness();
    const p2 = healthService.checkReadiness();
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    for (const resolve of resolvers) {
      resolve(new Response(null, { status: 200 }));
    }

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(r1.ready).toBe(true);
  });
});
