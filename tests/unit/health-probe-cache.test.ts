import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { ReadinessProbeOutput } from "@/dto/services";
import {
  clearInFlightReadinessProbeIfMatch,
  getCachedReadinessProbe,
  getInFlightReadinessProbe,
  resetReadyProbeCacheForTests,
  setCachedReadinessProbe,
  setInFlightReadinessProbe,
} from "@/lib/health/probe-cache";

function makeProbeOutput(ready = true): ReadinessProbeOutput {
  return {
    ready,
    dbReachable: ready,
    timestamp: "2026-12-15T00:00:00.000Z",
    checks: {
      env: "ok",
      supabase: ready ? "ok" : "error",
    },
  };
}

describe("lib/health/probe-cache", () => {
  beforeEach(() => {
    resetReadyProbeCacheForTests();
  });

  afterEach(() => {
    resetReadyProbeCacheForTests();
  });

  it("stores, reads, and resets cached readiness probe results", () => {
    expect(getCachedReadinessProbe()).toBeNull();

    const entry = {
      cacheKey: "https://example.supabase.co:anon",
      result: makeProbeOutput(true),
      expiresAt: Date.now() + 2000,
    };
    setCachedReadinessProbe(entry);
    expect(getCachedReadinessProbe()).toEqual(entry);

    resetReadyProbeCacheForTests();
    expect(getCachedReadinessProbe()).toBeNull();
  });

  it("only clears the in-flight probe when the promise reference matches", () => {
    const firstPromise = Promise.resolve(makeProbeOutput(true));
    const secondPromise = Promise.resolve(makeProbeOutput(false));

    setInFlightReadinessProbe({
      cacheKey: "k1",
      promise: firstPromise,
    });
    expect(getInFlightReadinessProbe()?.promise).toBe(firstPromise);

    // Non-matching promise must not clear the active in-flight entry
    clearInFlightReadinessProbeIfMatch(secondPromise);
    expect(getInFlightReadinessProbe()?.promise).toBe(firstPromise);

    // Matching promise clears the active in-flight entry
    clearInFlightReadinessProbeIfMatch(firstPromise);
    expect(getInFlightReadinessProbe()).toBeNull();

    setInFlightReadinessProbe({
      cacheKey: "k2",
      promise: secondPromise,
    });
    resetReadyProbeCacheForTests();
    expect(getInFlightReadinessProbe()).toBeNull();
  });
});
