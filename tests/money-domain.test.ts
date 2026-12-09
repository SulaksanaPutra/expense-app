import { describe, expect, it } from "vitest";
import type {
  CurrencyOption,
  FormatMinorUnitsOptions,
} from "@/types/utils";
import {
  DEFAULT_USD_PER_UNIT,
  SUPPORTED_CURRENCIES,
  convertMinorUnitsToCurrency,
  formatCompactMinorUnits,
  formatMinorUnits,
  formatMinorUnitsDecimal,
  getCurrencyMinorDigits,
  getCurrencySymbol,
  getFallbackFxRate,
  isValidCurrencyCode,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";

describe("money domain module", () => {
  describe("SUPPORTED_CURRENCIES and DEFAULT_USD_PER_UNIT", () => {
    it("defines every supported currency with exact code, non-empty label, symbol, and minorDigits", () => {
      const expected: CurrencyOption[] = [
        { code: "USD", label: "USD — US Dollar ($)", symbol: "$", minorDigits: 2 },
        { code: "EUR", label: "EUR — Euro (€)", symbol: "€", minorDigits: 2 },
        { code: "GBP", label: "GBP — British Pound (£)", symbol: "£", minorDigits: 2 },
        { code: "CAD", label: "CAD — Canadian Dollar (CA$)", symbol: "CA$", minorDigits: 2 },
        { code: "AUD", label: "AUD — Australian Dollar (A$)", symbol: "A$", minorDigits: 2 },
        { code: "CHF", label: "CHF — Swiss Franc (CHF)", symbol: "CHF", minorDigits: 2 },
        { code: "JPY", label: "JPY — Japanese Yen (¥)", symbol: "¥", minorDigits: 0 },
        { code: "IDR", label: "IDR — Indonesian Rupiah (Rp)", symbol: "Rp", minorDigits: 2 },
        { code: "SGD", label: "SGD — Singapore Dollar (S$)", symbol: "S$", minorDigits: 2 },
        { code: "THB", label: "THB — Thai Baht (฿)", symbol: "฿", minorDigits: 2 },
        { code: "MYR", label: "MYR — Malaysian Ringgit (RM)", symbol: "RM", minorDigits: 2 },
        { code: "KRW", label: "KRW — South Korean Won (₩)", symbol: "₩", minorDigits: 0 },
        { code: "INR", label: "INR — Indian Rupee (₹)", symbol: "₹", minorDigits: 2 },
        { code: "MXN", label: "MXN — Mexican Peso (MX$)", symbol: "MX$", minorDigits: 2 },
      ];

      expect(SUPPORTED_CURRENCIES).toHaveLength(expected.length);
      expect(SUPPORTED_CURRENCIES).toEqual(expected);

      for (const option of SUPPORTED_CURRENCIES) {
        expect(option.label.trim().length).toBeGreaterThan(0);
        expect(option.symbol.trim().length).toBeGreaterThan(0);
        expect(isValidCurrencyCode(option.code)).toBe(true);
      }
    });

    it("defines exact deterministic USD-per-unit fallback FX rates for all supported currencies", () => {
      expect(DEFAULT_USD_PER_UNIT).toEqual({
        USD: 1,
        EUR: 1.085,
        GBP: 1.27,
        CAD: 0.725,
        AUD: 0.655,
        CHF: 1.135,
        JPY: 0.006667,
        IDR: 0.000063,
        SGD: 0.745,
        THB: 0.029,
        MYR: 0.225,
        KRW: 0.00072,
        INR: 0.0119,
        MXN: 0.05,
      });
    });
  });

  describe("isValidCurrencyCode", () => {
    it("accepts strictly 3 uppercase ASCII letters", () => {
      expect(isValidCurrencyCode("USD")).toBe(true);
      expect(isValidCurrencyCode("JPY")).toBe(true);
      expect(isValidCurrencyCode("MXN")).toBe(true);
    });

    it("rejects lowercase, wrong length, digits, symbols, and whitespace", () => {
      expect(isValidCurrencyCode("usd")).toBe(false);
      expect(isValidCurrencyCode("Usd")).toBe(false);
      expect(isValidCurrencyCode("US")).toBe(false);
      expect(isValidCurrencyCode("USDA")).toBe(false);
      expect(isValidCurrencyCode("")).toBe(false);
      expect(isValidCurrencyCode("US1")).toBe(false);
      expect(isValidCurrencyCode("123")).toBe(false);
      expect(isValidCurrencyCode("US$")).toBe(false);
      expect(isValidCurrencyCode(" USD")).toBe(false);
      expect(isValidCurrencyCode("USD ")).toBe(false);
    });
  });

  describe("getCurrencyMinorDigits", () => {
    it("returns minor digits for default, known, and lowercase currency codes", () => {
      expect(getCurrencyMinorDigits()).toBe(2);
      expect(getCurrencyMinorDigits("USD")).toBe(2);
      expect(getCurrencyMinorDigits("EUR")).toBe(2);
      expect(getCurrencyMinorDigits("JPY")).toBe(0);
      expect(getCurrencyMinorDigits("KRW")).toBe(0);
      expect(getCurrencyMinorDigits("jpy")).toBe(0);
      expect(getCurrencyMinorDigits("eur")).toBe(2);
    });

    it("resolves unlisted ISO currencies via Intl and falls back to 2 on invalid codes", () => {
      expect(getCurrencyMinorDigits("KWD")).toBe(3);
      expect(getCurrencyMinorDigits("BHD")).toBe(3);
      expect(getCurrencyMinorDigits("INVALID")).toBe(2);
      expect(getCurrencyMinorDigits("")).toBe(2);
    });
  });

  describe("getCurrencySymbol", () => {
    it("returns exact symbols for default, known, and lowercase currency codes", () => {
      expect(getCurrencySymbol()).toBe("$");
      expect(getCurrencySymbol("USD")).toBe("$");
      expect(getCurrencySymbol("EUR")).toBe("€");
      expect(getCurrencySymbol("eur")).toBe("€");
      expect(getCurrencySymbol("GBP")).toBe("£");
      expect(getCurrencySymbol("JPY")).toBe("¥");
      expect(getCurrencySymbol("jpy")).toBe("¥");
      expect(getCurrencySymbol("KRW")).toBe("₩");
      expect(getCurrencySymbol("INR")).toBe("₹");
      expect(getCurrencySymbol("MXN")).toBe("MX$");
      expect(getCurrencySymbol("MYR")).toBe("RM");
      expect(getCurrencySymbol("CHF")).toBe("CHF");
    });

    it("resolves unlisted ISO currencies and falls back to normalized code on invalid codes", () => {
      expect(getCurrencySymbol("BRL")).toBe("R$");
      expect(getCurrencySymbol("invalid")).toBe("INVALID");
      expect(getCurrencySymbol("")).toBe("");
    });
  });

  describe("getFallbackFxRate", () => {
    it("returns 1 for identical currencies regardless of case or whitespace", () => {
      expect(getFallbackFxRate("USD", "USD")).toBe(1);
      expect(getFallbackFxRate(" eur ", "EUR")).toBe(1);
      expect(getFallbackFxRate("jpy", " JPY ")).toBe(1);
    });

    it("computes deterministic 6-decimal cross rates and falls back to 1 for unknown currencies", () => {
      expect(getFallbackFxRate("EUR", "USD")).toBe(1.085);
      expect(getFallbackFxRate("USD", "EUR")).toBe(0.921659);
      expect(getFallbackFxRate("GBP", "EUR")).toBe(1.170507);
      expect(getFallbackFxRate("JPY", "USD")).toBe(0.006667);
      expect(getFallbackFxRate("ZZZ", "USD")).toBe(1);
      expect(getFallbackFxRate("USD", "ZZZ")).toBe(1);
      expect(getFallbackFxRate("EUR", "ZZZ")).toBe(1.085);
      expect(getFallbackFxRate("ZZZ", "EUR")).toBe(0.921659);
    });
  });

  describe("convertMinorUnitsToCurrency", () => {
    it("handles non-finite, zero, fractional truncation, and identity currency conversions", () => {
      expect(convertMinorUnitsToCurrency(Number.NaN, "EUR", "USD")).toBe(0);
      expect(convertMinorUnitsToCurrency(Number.POSITIVE_INFINITY, "EUR", "USD")).toBe(0);
      expect(convertMinorUnitsToCurrency(Number.NEGATIVE_INFINITY, "EUR", "USD")).toBe(0);
      expect(Object.is(convertMinorUnitsToCurrency(-0, "EUR", "USD"), 0)).toBe(true);
      expect(convertMinorUnitsToCurrency(0, "EUR", "USD")).toBe(0);
      expect(convertMinorUnitsToCurrency(1234, " usd ", "USD")).toBe(1234);
      expect(convertMinorUnitsToCurrency(1234.9, "USD", "USD")).toBe(1234);
    });

    it("uses valid positive supplied FX rates and falls back when rate is missing or <= 0", () => {
      expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: 1.1 })).toBe(1100);
      expect(convertMinorUnitsToCurrency(1000, " eur ", "usd", { EUR: 1.1 })).toBe(1100);
      expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: 0 })).toBe(1085);
      expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: -1.5 })).toBe(1085);
      expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: Number.NaN })).toBe(1085);
      expect(
        convertMinorUnitsToCurrency(1000, "EUR", "USD", { EUR: Number.POSITIVE_INFINITY }),
      ).toBe(1085);
      expect(convertMinorUnitsToCurrency(1000, "EUR", "USD", {})).toBe(1085);
    });

    it("converts accurately between 2-digit and 0-digit currencies and preserves sign", () => {
      // $10.00 USD -> 1500 JPY at 150 JPY/USD
      expect(convertMinorUnitsToCurrency(1000, "USD", "JPY", { USD: 150 })).toBe(1500);
      // 1500 JPY -> $10.00 USD at 0.006667 USD/JPY (1500 * 0.006667 * 100 = 1000.05 -> 1000)
      expect(convertMinorUnitsToCurrency(1500, "JPY", "USD", { JPY: 0.006667 })).toBe(1000);
      // Negative amount
      expect(convertMinorUnitsToCurrency(-1000, "EUR", "USD", { EUR: 1.1 })).toBe(-1100);
      // Negative rounding to 0 returns +0 (never -0)
      const roundedToZero = convertMinorUnitsToCurrency(-1, "IDR", "USD", { IDR: 0.0001 });
      expect(Object.is(roundedToZero, 0)).toBe(true);
    });
  });

  describe("formatMinorUnitsDecimal", () => {
    it("formats positive, zero, negative, and sub-unit amounts for 2-digit and 0-digit currencies", () => {
      expect(formatMinorUnitsDecimal(18250)).toBe("182.50");
      expect(formatMinorUnitsDecimal(0, "USD")).toBe("0.00");
      expect(formatMinorUnitsDecimal(-0, "USD")).toBe("0.00");
      expect(formatMinorUnitsDecimal(5, "USD")).toBe("0.05");
      expect(formatMinorUnitsDecimal(50, "USD")).toBe("0.50");
      expect(formatMinorUnitsDecimal(-18250, "USD")).toBe("-182.50");
      expect(formatMinorUnitsDecimal(-5, "USD")).toBe("-0.05");
      expect(formatMinorUnitsDecimal(1500, "JPY")).toBe("1500");
      expect(formatMinorUnitsDecimal(1500, "jpy")).toBe("1500");
      expect(formatMinorUnitsDecimal(-1500, "KRW")).toBe("-1500");
      expect(formatMinorUnitsDecimal(0, "JPY")).toBe("0");
    });

    it("supports showPlus, absolute, bigint, non-finite, float truncation, and invalid currency fallback", () => {
      const plusOpts: FormatMinorUnitsOptions = { showPlus: true };
      expect(formatMinorUnitsDecimal(18250, "USD", plusOpts)).toBe("+182.50");
      expect(formatMinorUnitsDecimal(0, "USD", plusOpts)).toBe("0.00");
      expect(formatMinorUnitsDecimal(-18250, "USD", plusOpts)).toBe("-182.50");
      expect(formatMinorUnitsDecimal(-18250, "USD", { absolute: true })).toBe("182.50");
      expect(
        formatMinorUnitsDecimal(-18250, "USD", { absolute: true, showPlus: true }),
      ).toBe("182.50");
      expect(formatMinorUnitsDecimal(BigInt("900719925474099312"), "USD")).toBe(
        "9007199254740993.12",
      );
      expect(formatMinorUnitsDecimal(Number.NaN, "USD")).toBe("0.00");
      expect(formatMinorUnitsDecimal(Number.POSITIVE_INFINITY, "USD")).toBe("0.00");
      expect(formatMinorUnitsDecimal(18250.9, "USD")).toBe("182.50");
      expect(formatMinorUnitsDecimal(1500, "INVALID")).toBe("15.00");
    });
  });

  describe("formatMinorUnits", () => {
    it("formats 2-digit and 0-digit currencies with grouping, symbols, and sign options", () => {
      expect(formatMinorUnits(18250)).toBe("$182.50");
      expect(formatMinorUnits(123456789, "USD")).toBe("$1,234,567.89");
      expect(formatMinorUnits(0, "USD")).toBe("$0.00");
      expect(formatMinorUnits(-18250, "USD")).toBe("-$182.50");
      expect(formatMinorUnits(18250, "USD", { showPlus: true })).toBe("+$182.50");
      expect(formatMinorUnits(0, "USD", { showPlus: true })).toBe("$0.00");
      expect(formatMinorUnits(-18250, "USD", { absolute: true })).toBe("$182.50");

      expect(formatMinorUnits(1250, "EUR")).toBe("€12.50");
      expect(formatMinorUnits(1250, "eur")).toBe("€12.50");
      expect(formatMinorUnits(1250, "GBP")).toBe("£12.50");
      expect(formatMinorUnits(1250, "INR")).toBe("₹12.50");
      expect(formatMinorUnits(1250, "MXN")).toBe("MX$12.50");
      expect(formatMinorUnits(1250, "MYR")).toMatch(/^(?:MYR\s?|RM)12\.50$/);

      expect(formatMinorUnits(1500, "JPY")).toBe("¥1,500");
      expect(formatMinorUnits(-1500, "JPY")).toBe("-¥1,500");
      expect(formatMinorUnits(0, "KRW")).toBe("₩0");
      expect(formatMinorUnits(25000, "KRW")).toBe("₩25,000");
    });

    it("handles bigint, non-finite inputs, and invalid currency codes", () => {
      expect(formatMinorUnits(BigInt(500), "USD")).toBe("$5.00");
      expect(formatMinorUnits(Number.NaN, "USD")).toBe("$0.00");
      expect(formatMinorUnits(500, "NOPE")).toBe("$5.00");
    });
  });

  describe("formatCompactMinorUnits", () => {
    it("delegates to formatMinorUnits below 1,000,000 major units", () => {
      expect(formatCompactMinorUnits(99_999_999, "USD")).toBe("$999,999.99");
      expect(formatCompactMinorUnits(999_999, "JPY")).toBe("¥999,999");
      expect(formatCompactMinorUnits(-99_999_999, "USD")).toBe("-$999,999.99");
    });

    it("formats M, B, and T tiers at and above 1,000,000 major units including tier rollovers", () => {
      expect(formatCompactMinorUnits(100_000_000, "USD")).toBe("$1.0M");
      expect(formatCompactMinorUnits(1_000_000, "JPY")).toBe("¥1.0M");
      expect(formatCompactMinorUnits(11_240_000_000, "USD")).toBe("$112.4M");
      expect(formatCompactMinorUnits(99_994_000_000, "USD")).toBe("$999.9M");
      expect(formatCompactMinorUnits(99_995_000_000, "USD")).toBe("$1.0B");
      expect(formatCompactMinorUnits(1_000_000_000, "JPY")).toBe("¥1.0B");
      expect(formatCompactMinorUnits(250_000_000_000, "USD")).toBe("$2.5B");
      expect(formatCompactMinorUnits(BigInt("99994000000000"), "USD")).toBe("$999.9B");
      expect(formatCompactMinorUnits(BigInt("99995000000000"), "USD")).toBe("$1.0T");
      expect(formatCompactMinorUnits(BigInt("150000000000000"), "USD")).toBe("$1.5T");
    });

    it("applies sign options and handles huge non-finite major values", () => {
      expect(formatCompactMinorUnits(-100_000_000, "USD")).toBe("-$1.0M");
      expect(formatCompactMinorUnits(-100_000_000, "USD", { absolute: true })).toBe("$1.0M");
      expect(formatCompactMinorUnits(100_000_000, "USD", { showPlus: true })).toBe("+$1.0M");
      expect(formatCompactMinorUnits(-100_000_000, "USD", { showPlus: true })).toBe("-$1.0M");
      expect(formatCompactMinorUnits(100_000_000, "NOPE")).toBe("$1.0M");

      const huge = BigInt(`1${"0".repeat(312)}`);
      const hugeFormatted = formatCompactMinorUnits(huge, "USD");
      expect(hugeFormatted.startsWith("$10")).toBe(true);
      expect(hugeFormatted.endsWith("T")).toBe(false);
    });
  });

  describe("parseCurrencyInputToMinorUnits", () => {
    it("parses valid decimals, integer strings, and comma/space-grouped inputs", () => {
      expect(parseCurrencyInputToMinorUnits("4500.50")).toBe(450050);
      expect(parseCurrencyInputToMinorUnits("100", "USD")).toBe(10000);
      expect(parseCurrencyInputToMinorUnits("12.5", "USD")).toBe(1250);
      expect(parseCurrencyInputToMinorUnits("0.05", "USD")).toBe(5);
      expect(parseCurrencyInputToMinorUnits("0", "USD")).toBe(0);
      expect(parseCurrencyInputToMinorUnits("0.00", "USD")).toBe(0);
      expect(parseCurrencyInputToMinorUnits("1,234.56", "USD")).toBe(123456);
      expect(parseCurrencyInputToMinorUnits(" 1 234.50 ", "USD")).toBe(123450);
      expect(parseCurrencyInputToMinorUnits("1500", "JPY")).toBe(1500);
      expect(parseCurrencyInputToMinorUnits("25,000", "KRW")).toBe(25000);
    });

    it("returns null for empty, negative, currency-symbol, over-precision, NaN, and overflow inputs", () => {
      expect(parseCurrencyInputToMinorUnits("", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("   ", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("-10.00", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("+10.00", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("$10.00", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("abc", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("NaN", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits(".50", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("10.", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("10.123", "USD")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("1500.5", "JPY")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("1500.0", "JPY")).toBeNull();
      expect(parseCurrencyInputToMinorUnits("9999999999999999", "USD")).toBeNull();
    });
  });

  describe("parseSignedCurrencyInputToMinorUnits", () => {
    it("parses positive, explicit-plus, negative, and zero inputs", () => {
      expect(parseSignedCurrencyInputToMinorUnits("25.50")).toBe(2550);
      expect(parseSignedCurrencyInputToMinorUnits("+25.50", "USD")).toBe(2550);
      expect(parseSignedCurrencyInputToMinorUnits("-25.50", "USD")).toBe(-2550);
      expect(parseSignedCurrencyInputToMinorUnits(" -1,200.05 ", "USD")).toBe(-120005);
      expect(parseSignedCurrencyInputToMinorUnits("-1500", "JPY")).toBe(-1500);
      expect(Object.is(parseSignedCurrencyInputToMinorUnits("-0", "USD"), 0)).toBe(true);
      expect(Object.is(parseSignedCurrencyInputToMinorUnits("-0.00", "USD"), 0)).toBe(true);
      expect(Object.is(parseSignedCurrencyInputToMinorUnits("+0.00", "USD"), 0)).toBe(true);
    });

    it("returns null for empty, malformed, or over-precision signed inputs", () => {
      expect(parseSignedCurrencyInputToMinorUnits("", "USD")).toBeNull();
      expect(parseSignedCurrencyInputToMinorUnits("   ", "USD")).toBeNull();
      expect(parseSignedCurrencyInputToMinorUnits("--10.00", "USD")).toBeNull();
      expect(parseSignedCurrencyInputToMinorUnits("abc", "USD")).toBeNull();
      expect(parseSignedCurrencyInputToMinorUnits("-10.123", "USD")).toBeNull();
      expect(parseSignedCurrencyInputToMinorUnits("-1500.5", "JPY")).toBeNull();
    });
  });
});
