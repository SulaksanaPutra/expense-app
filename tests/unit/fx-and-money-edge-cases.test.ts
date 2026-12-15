import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FX_ERROR_CODES, FX_RATE_SOURCE } from "@/types/fx";
import {
  convertMinorUnitsToCurrency,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";

let fxService: (typeof import("@/services/fx.service"))["fxService"];
let ValidationDomainError: (typeof import("@/lib/errors"))["ValidationDomainError"];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function generateDistinctCurrencyCodes(count: number, exclude: Set<string>): string[] {
  const codes: string[] = [];
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (let i = 0; i < alphabet.length && codes.length < count; i += 1) {
    for (let j = 0; j < alphabet.length && codes.length < count; j += 1) {
      for (let k = 0; k < alphabet.length && codes.length < count; k += 1) {
        const code = `${alphabet[i]}${alphabet[j]}${alphabet[k]}`;
        if (!exclude.has(code)) {
          codes.push(code);
        }
      }
    }
  }
  return codes;
}

beforeEach(async () => {
  vi.resetModules();
  ({ ValidationDomainError } = await import("@/lib/errors"));
  ({ fxService } = await import("@/services/fx.service"));
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("fxService.getRate edge cases", () => {
  it("validates 3-letter ISO currency codes and short-circuits identical pairs without fetching", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    for (const badPair of [
      { from: "", to: "USD" },
      { from: "US", to: "EUR" },
      { from: "USDD", to: "EUR" },
      { from: "USD", to: "123" },
      { from: "U$D", to: "EUR" },
    ]) {
      await expect(fxService.getRate(badPair)).rejects.toThrow(
        ValidationDomainError,
      );
      await expect(fxService.getRate(badPair)).rejects.toMatchObject({
        details: { code: FX_ERROR_CODES.INVALID_CURRENCY },
      });
    }

    const same = await fxService.getRate({ from: " usd ", to: "USD" });
    expect(same).toEqual({
      from: "USD",
      to: "USD",
      rate: 1,
      source: FX_RATE_SOURCE.API,
      isFallback: false,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("deduplicates concurrent in-flight requests and serves subsequent calls from cache", async () => {
    let resolveFetch: ((res: Response) => void) | null = null;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = fxService.getRate({ from: " eur ", to: " usd " });
    const p2 = fxService.getRate({ from: "EUR", to: "USD" });

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(resolveFetch).not.toBeNull();
    resolveFetch!(jsonResponse({ rates: { USD: 1.0987654 } }));

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual({
      from: "EUR",
      to: "USD",
      rate: 1.098765,
      source: FX_RATE_SOURCE.API,
      isFallback: false,
    });
    expect(r2).toEqual(r1);

    const cached = await fxService.getRate({ from: "EUR", to: "USD" });
    expect(cached).toEqual({
      from: "EUR",
      to: "USD",
      rate: 1.098765,
      source: FX_RATE_SOURCE.CACHE,
      isFallback: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it("evicts the oldest cache entry in FIFO order when exceeding 500 pairs", async () => {
    const targets = generateDistinctCurrencyCodes(501, new Set(["USD"]));
    let callCount = 0;
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(
      async (input) => {
        callCount += 1;
        const url = new URL(String(input));
        const to = url.searchParams.get("to") ?? "EUR";
        return jsonResponse({ rates: { [to]: 1 + callCount / 1000 } });
      },
    );

    for (let i = 0; i < 500; i += 1) {
      await fxService.getRate({ from: "USD", to: targets[i] });
    }
    expect(fetchSpy).toHaveBeenCalledTimes(500);

    // Reading the first entry does not refresh its insertion order (FIFO, not LRU)
    const firstCached = await fxService.getRate({ from: "USD", to: targets[0] });
    expect(firstCached.source).toBe(FX_RATE_SOURCE.CACHE);
    expect(fetchSpy).toHaveBeenCalledTimes(500);

    // 501st distinct pair evicts targets[0]
    await fxService.getRate({ from: "USD", to: targets[500] });
    expect(fetchSpy).toHaveBeenCalledTimes(501);

    // targets[1] remains cached before refetching targets[0]
    const secondStillCached = await fxService.getRate({
      from: "USD",
      to: targets[1],
    });
    expect(secondStillCached.source).toBe(FX_RATE_SOURCE.CACHE);
    expect(fetchSpy).toHaveBeenCalledTimes(501);

    // targets[0] is now a cache miss (and re-inserting it evicts targets[1])
    const refetchedFirst = await fxService.getRate({
      from: "USD",
      to: targets[0],
    });
    expect(refetchedFirst.source).toBe(FX_RATE_SOURCE.API);
    expect(fetchSpy).toHaveBeenCalledTimes(502);

    const thirdStillCached = await fxService.getRate({
      from: "USD",
      to: targets[2],
    });
    expect(thirdStillCached.source).toBe(FX_RATE_SOURCE.CACHE);
    expect(fetchSpy).toHaveBeenCalledTimes(502);
  });

  it("falls back to static rates on HTTP errors, invalid rates, and network failures with short 20s TTL", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-15T00:00:00.000Z"));
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response("upstream unavailable", { status: 503 }),
      )
      .mockResolvedValueOnce(jsonResponse({ rates: { USD: 1.15 } }, 200))
      .mockResolvedValueOnce(jsonResponse({ rates: { JPY: 0 } }, 200))
      .mockRejectedValueOnce(new Error("ECONNREFUSED"));

    // 1. Non-OK response -> fallback rate (EUR -> USD = 1.085)
    const httpFallback = await fxService.getRate({ from: "EUR", to: "USD" });
    expect(httpFallback).toEqual({
      from: "EUR",
      to: "USD",
      rate: 1.085,
      source: FX_RATE_SOURCE.FALLBACK,
      isFallback: true,
    });

    // Within 20s TTL -> cached fallback without refetching
    vi.advanceTimersByTime(10_000);
    const cachedFallback = await fxService.getRate({ from: "EUR", to: "USD" });
    expect(cachedFallback).toEqual(httpFallback);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Past 20s TTL -> refetches and recovers live API rate
    vi.advanceTimersByTime(10_001);
    const recovered = await fxService.getRate({ from: "EUR", to: "USD" });
    expect(recovered).toEqual({
      from: "EUR",
      to: "USD",
      rate: 1.15,
      source: FX_RATE_SOURCE.API,
      isFallback: false,
    });
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    // 2. Non-positive rate in 200 payload -> static fallback (USD -> JPY = 1 / 0.006667 = 149.9925)
    const invalidPayloadFallback = await fxService.getRate({
      from: "USD",
      to: "JPY",
    });
    expect(invalidPayloadFallback).toEqual({
      from: "USD",
      to: "JPY",
      rate: Number((1 / 0.006667).toFixed(6)),
      source: FX_RATE_SOURCE.FALLBACK,
      isFallback: true,
    });

    // 3. Network rejection for unknown currencies -> logs warning and defaults to 1
    const networkFallback = await fxService.getRate({
      from: "ZZZ",
      to: "YYY",
    });
    expect(networkFallback).toEqual({
      from: "ZZZ",
      to: "YYY",
      rate: 1,
      source: FX_RATE_SOURCE.FALLBACK,
      isFallback: true,
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });
});

describe("convertMinorUnitsToCurrency edge cases", () => {
  it("converts accurately between 2-digit (USD) and 0-digit (JPY) currencies", () => {
    expect(
      convertMinorUnitsToCurrency(1000, "USD", "JPY", { USD: 150 }),
    ).toBe(1500);
    expect(
      convertMinorUnitsToCurrency(1500, "JPY", "USD", { JPY: 0.006667 }),
    ).toBe(1000);
    expect(
      convertMinorUnitsToCurrency(-1000, " usd ", " jpy ", { USD: 150 }),
    ).toBe(-1500);
  });

  it("normalizes -0, sub-unit negative rounding, NaN, and Infinity to positive 0", () => {
    expect(Object.is(convertMinorUnitsToCurrency(-0, "USD", "USD"), 0)).toBe(
      true,
    );
    expect(
      Object.is(convertMinorUnitsToCurrency(-0, "USD", "JPY", { USD: 150 }), 0),
    ).toBe(true);
    expect(Object.is(convertMinorUnitsToCurrency(-0.4, "USD", "USD"), 0)).toBe(
      true,
    );
    // -1 JPY at 0.00001 USD/JPY rounds to 0 minor USD -> must be +0, never -0
    expect(
      Object.is(
        convertMinorUnitsToCurrency(-1, "JPY", "USD", { JPY: 0.00001 }),
        0,
      ),
    ).toBe(true);
    expect(convertMinorUnitsToCurrency(Number.NaN, "USD", "EUR")).toBe(0);
    expect(
      convertMinorUnitsToCurrency(Number.POSITIVE_INFINITY, "USD", "EUR"),
    ).toBe(0);
    expect(
      convertMinorUnitsToCurrency(Number.NEGATIVE_INFINITY, "USD", "EUR"),
    ).toBe(0);
  });

  it("truncates fractional minor units and ignores non-positive or non-finite supplied rates", () => {
    expect(convertMinorUnitsToCurrency(1050.9, "USD", "USD")).toBe(1050);

    const expectedFallback = Math.round(10 * 1.085 * 100);
    expect(
      convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: 0 }),
    ).toBe(expectedFallback);
    expect(
      convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: -1.5 }),
    ).toBe(expectedFallback);
    expect(
      convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: Number.NaN }),
    ).toBe(expectedFallback);
    expect(
      convertMinorUnitsToCurrency(1000, "EUR", "USD", {
        EUR: Number.POSITIVE_INFINITY,
      }),
    ).toBe(expectedFallback);
  });
});

describe("parseCurrencyInputToMinorUnits edge cases", () => {
  it("handles 0-digit currencies (JPY, KRW) and rejects any decimal fraction", () => {
    expect(parseCurrencyInputToMinorUnits("1500", "JPY")).toBe(1500);
    expect(parseCurrencyInputToMinorUnits(" 1,500 ", "KRW")).toBe(1500);
    expect(parseCurrencyInputToMinorUnits("1500.0", "JPY")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("1500.5", "JPY")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("1500.", "KRW")).toBeNull();
  });

  it("parses valid 2-digit currency inputs and rejects excess decimal precision", () => {
    expect(parseCurrencyInputToMinorUnits("12", "USD")).toBe(1200);
    expect(parseCurrencyInputToMinorUnits("12.5", "USD")).toBe(1250);
    expect(parseCurrencyInputToMinorUnits("1,234.56", "USD")).toBe(123456);
    expect(parseCurrencyInputToMinorUnits("0.00", "USD")).toBe(0);
    expect(parseCurrencyInputToMinorUnits("12.345", "USD")).toBeNull();
  });

  it("enforces Number.MAX_SAFE_INTEGER boundary and rejects overflow", () => {
    expect(
      parseCurrencyInputToMinorUnits("90071992547409.91", "USD"),
    ).toBe(Number.MAX_SAFE_INTEGER);
    expect(
      parseCurrencyInputToMinorUnits("90071992547409.92", "USD"),
    ).toBeNull();
    expect(
      parseCurrencyInputToMinorUnits("9007199254740992", "JPY"),
    ).toBeNull();
    expect(
      parseCurrencyInputToMinorUnits("99999999999999999999", "USD"),
    ).toBeNull();
  });

  it("rejects empty, signed, currency-prefixed, and malformed inputs", () => {
    for (const raw of [
      "",
      "   ",
      "-10",
      "+10",
      "$10.00",
      ".50",
      "10.",
      "10.1.2",
      "1e5",
      "NaN",
      "Infinity",
      "abc",
    ]) {
      expect(parseCurrencyInputToMinorUnits(raw, "USD")).toBeNull();
    }
  });

  it("parses signed currency inputs and normalizes -0.00 to +0", () => {
    expect(parseSignedCurrencyInputToMinorUnits("-12.50", "USD")).toBe(-1250);
    expect(parseSignedCurrencyInputToMinorUnits("+12.50", "USD")).toBe(1250);
    expect(
      Object.is(parseSignedCurrencyInputToMinorUnits("-0.00", "USD"), 0),
    ).toBe(true);
    expect(parseSignedCurrencyInputToMinorUnits("--10", "USD")).toBeNull();
  });
});
