import { describe, expect, it } from "vitest";
import {
  convertMinorUnitsToCurrency,
  formatMinorUnits,
  formatMinorUnitsDecimal,
  getCurrencyMinorDigits,
  getCurrencySymbol,
  isValidCurrencyCode,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
  safeInt,
} from "@/utils/money";

describe("safeInt", () => {
  it("normalizes non-finite numbers and negative zero to positive zero", () => {
    expect(safeInt(Number.NaN)).toBe(0);
    expect(safeInt(Number.POSITIVE_INFINITY)).toBe(0);
    expect(safeInt(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(Object.is(safeInt(-0), 0)).toBe(true);
    expect(Object.is(safeInt(-0.9), 0)).toBe(true);
  });

  it("truncates finite positive and negative floats toward zero", () => {
    expect(safeInt(42.99)).toBe(42);
    expect(safeInt(-42.99)).toBe(-42);
    expect(safeInt(0)).toBe(0);
  });
});

describe("isValidCurrencyCode", () => {
  it("accepts strictly 3 uppercase ASCII letters", () => {
    expect(isValidCurrencyCode("USD")).toBe(true);
    expect(isValidCurrencyCode("JPY")).toBe(true);
    expect(isValidCurrencyCode("KWD")).toBe(true);
    expect(isValidCurrencyCode("usd")).toBe(false);
    expect(isValidCurrencyCode("US")).toBe(false);
    expect(isValidCurrencyCode("USDD")).toBe(false);
    expect(isValidCurrencyCode("123")).toBe(false);
    expect(isValidCurrencyCode("")).toBe(false);
  });
});

describe("getCurrencyMinorDigits and getCurrencySymbol", () => {
  it("resolves known, Intl-supported, and invalid currency codes", () => {
    expect(getCurrencyMinorDigits("usd")).toBe(2);
    expect(getCurrencyMinorDigits(" jpy ")).toBe(0);
    expect(getCurrencyMinorDigits("KRW")).toBe(0);
    expect(getCurrencyMinorDigits("KWD")).toBe(3);
    expect(getCurrencyMinorDigits("")).toBe(2);
    expect(getCurrencyMinorDigits("INVALID")).toBe(2);

    expect(getCurrencySymbol("eur")).toBe("€");
    expect(getCurrencySymbol(" jpy ")).toBe("¥");
    expect(getCurrencySymbol("INVALID")).toBe("INVALID");
    expect(getCurrencySymbol("")).toBe("");
  });
});

describe("convertMinorUnitsToCurrency", () => {
  it("handles non-finite inputs, negative zero, and same-currency short-circuit", () => {
    expect(convertMinorUnitsToCurrency(Number.NaN, "USD", "EUR")).toBe(0);
    expect(
      convertMinorUnitsToCurrency(Number.POSITIVE_INFINITY, "USD", "EUR"),
    ).toBe(0);
    expect(
      convertMinorUnitsToCurrency(Number.NEGATIVE_INFINITY, "USD", "EUR"),
    ).toBe(0);
    expect(Object.is(convertMinorUnitsToCurrency(-0, "USD", "EUR"), 0)).toBe(
      true,
    );
    expect(Object.is(convertMinorUnitsToCurrency(-0.5, "USD", "USD"), 0)).toBe(
      true,
    );
    expect(convertMinorUnitsToCurrency(1234.9, "usd", " USD ")).toBe(1234);
  });

  it("avoids premature floating-point division errors at half-up rounding boundaries", () => {
    expect(convertMinorUnitsToCurrency(29, "USD", "EUR", { USD: 1.5 })).toBe(
      44,
    );
    expect(convertMinorUnitsToCurrency(-29, "USD", "EUR", { USD: 1.5 })).toBe(
      -44,
    );
    expect(convertMinorUnitsToCurrency(29, "USD", "JPY", { USD: 150 })).toBe(
      44,
    );
    expect(convertMinorUnitsToCurrency(-29, "USD", "JPY", { USD: 150 })).toBe(
      -44,
    );
  });

  it("scales accurately across differing minor-unit digit counts", () => {
    expect(convertMinorUnitsToCurrency(1000, "USD", "JPY", { USD: 150 })).toBe(
      1500,
    );
    expect(
      convertMinorUnitsToCurrency(1000, "JPY", "USD", { JPY: 0.006667 }),
    ).toBe(667);
    expect(convertMinorUnitsToCurrency(100, "USD", "KWD", { USD: 0.305 })).toBe(
      305,
    );
  });

  it("falls back safely when supplied FX rate is invalid or overflow occurs", () => {
    const expectedFallback = convertMinorUnitsToCurrency(1000, "EUR", "USD");
    expect(
      convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: Number.NaN }),
    ).toBe(expectedFallback);
    expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: 0 })).toBe(
      expectedFallback,
    );
    expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: -1 })).toBe(
      expectedFallback,
    );
    expect(
      convertMinorUnitsToCurrency(Number.MAX_VALUE, "USD", "EUR", { USD: 10 }),
    ).toBe(0);
    expect(
      Object.is(
        convertMinorUnitsToCurrency(-1, "USD", "EUR", { USD: 0.001 }),
        0,
      ),
    ).toBe(true);
  });
});

describe("formatMinorUnitsDecimal and formatMinorUnits", () => {
  it("handles non-finite numbers, negative zero, and bigints without precision loss", () => {
    expect(formatMinorUnitsDecimal(Number.NaN, "USD")).toBe("0.00");
    expect(formatMinorUnitsDecimal(Number.POSITIVE_INFINITY, "USD")).toBe(
      "0.00",
    );
    expect(formatMinorUnitsDecimal(-0, "USD")).toBe("0.00");
    expect(formatMinorUnitsDecimal(-0.9, "USD")).toBe("0.00");
    expect(
      formatMinorUnitsDecimal(BigInt("123456789012345678901"), "USD"),
    ).toBe("1234567890123456789.01");
    expect(formatMinorUnits(BigInt("123456789012345678901"), "USD")).toBe(
      "$1,234,567,890,123,456,789.01",
    );
  });

  it("formats signs, zero-decimal currencies, and invalid currency fallbacks", () => {
    expect(formatMinorUnitsDecimal(500, "USD", { showPlus: true })).toBe(
      "+5.00",
    );
    expect(formatMinorUnitsDecimal(0, "USD", { showPlus: true })).toBe("0.00");
    expect(
      formatMinorUnitsDecimal(-500, "USD", { absolute: true, showPlus: true }),
    ).toBe("5.00");
    expect(formatMinorUnitsDecimal(-500, "JPY")).toBe("-500");
    expect(formatMinorUnits(-500, "USD")).toBe("-$5.00");
    expect(formatMinorUnits(500, "USD", { showPlus: true })).toBe("+$5.00");
    expect(formatMinorUnits(500, "JPY")).toBe("¥500");
    expect(formatMinorUnits(1234, "INVALID")).toBe("$12.34");
  });
});

describe("parseCurrencyInputToMinorUnits and parseSignedCurrencyInputToMinorUnits", () => {
  it("parses valid unsigned and signed amounts across 0, 2, and 3 minor digits", () => {
    expect(parseCurrencyInputToMinorUnits("1,234.5", "USD")).toBe(123450);
    expect(parseCurrencyInputToMinorUnits("500", "JPY")).toBe(500);
    expect(parseCurrencyInputToMinorUnits("1.234", "KWD")).toBe(1234);
    expect(parseSignedCurrencyInputToMinorUnits("-12.34", "USD")).toBe(-1234);
    expect(parseSignedCurrencyInputToMinorUnits("+12.34", "USD")).toBe(1234);
    expect(
      Object.is(parseSignedCurrencyInputToMinorUnits("-0.00", "USD"), 0),
    ).toBe(true);
  });

  it("rejects malformed inputs, excess decimals, and unsafe integers", () => {
    expect(parseCurrencyInputToMinorUnits("", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("10.123", "USD")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("10.5", "JPY")).toBeNull();
    expect(parseCurrencyInputToMinorUnits("-5.00", "USD")).toBeNull();
    expect(
      parseCurrencyInputToMinorUnits("90071992547409.92", "USD"),
    ).toBeNull();
    expect(parseCurrencyInputToMinorUnits("90071992547409.91", "USD")).toBe(
      Number.MAX_SAFE_INTEGER,
    );
    expect(parseSignedCurrencyInputToMinorUnits("--5.00", "USD")).toBeNull();
    expect(parseSignedCurrencyInputToMinorUnits("-", "USD")).toBeNull();
  });
});
