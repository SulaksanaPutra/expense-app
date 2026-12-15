import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { FxRateCacheOutput } from "@/dto/fx";
import {
  clearCacheForTests,
  deleteFxInFlight,
  getFxCache,
  getFxInFlight,
  setFxCache,
  setFxInFlight,
  type FxInFlightResult,
} from "@/lib/fx/cache";

function makeEntry(pair: string, rate = 1.08): FxRateCacheOutput {
  const [from, to] = pair.split(":");
  return {
    pair,
    from: from ?? "USD",
    to: to ?? "EUR",
    rate,
    isFallback: false,
    expiresAt: Date.now() + 60_000,
  };
}

describe("lib/fx/cache", () => {
  beforeEach(() => {
    clearCacheForTests();
  });

  afterEach(() => {
    clearCacheForTests();
  });

  it("stores, reads, and clears cached FX entries", () => {
    const entry = makeEntry("USD:EUR", 0.92);
    expect(getFxCache("USD:EUR")).toBeUndefined();

    setFxCache("USD:EUR", entry);
    expect(getFxCache("USD:EUR")).toEqual(entry);

    clearCacheForTests();
    expect(getFxCache("USD:EUR")).toBeUndefined();
  });

  it("evicts the oldest entry when exceeding the 500-entry cache limit", () => {
    for (let i = 0; i < 500; i += 1) {
      setFxCache(`PAIR:${i}`, makeEntry(`PAIR:${i}`, 1 + i / 1000));
    }
    expect(getFxCache("PAIR:0")).toBeDefined();

    // Updating an existing key should not evict PAIR:0
    setFxCache("PAIR:499", makeEntry("PAIR:499", 9.99));
    expect(getFxCache("PAIR:0")).toBeDefined();
    expect(getFxCache("PAIR:499")?.rate).toBe(9.99);

    // Inserting a 501st distinct key evicts the oldest key (PAIR:0)
    setFxCache("PAIR:500", makeEntry("PAIR:500", 2.5));
    expect(getFxCache("PAIR:0")).toBeUndefined();
    expect(getFxCache("PAIR:1")).toBeDefined();
    expect(getFxCache("PAIR:500")?.rate).toBe(2.5);
  });

  it("tracks, deletes, and resets in-flight FX promises", async () => {
    const pending: Promise<FxInFlightResult> = Promise.resolve({
      rate: 15800,
      isFallback: false,
    });

    setFxInFlight("USD:IDR", pending);
    expect(getFxInFlight("USD:IDR")).toBe(pending);
    await expect(getFxInFlight("USD:IDR")).resolves.toEqual({
      rate: 15800,
      isFallback: false,
    });

    deleteFxInFlight("USD:IDR");
    expect(getFxInFlight("USD:IDR")).toBeUndefined();

    setFxInFlight("USD:JPY", pending);
    clearCacheForTests();
    expect(getFxInFlight("USD:JPY")).toBeUndefined();
  });
});
