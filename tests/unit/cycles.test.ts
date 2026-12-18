import { describe, expect, it } from "vitest";
import {
  clampAnchorDay,
  getCurrentCycleSlug,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
} from "@/utils/cycles";

describe("clampAnchorDay", () => {
  it("clamps month-end days (29-31) to 28 and non-positive/non-finite inputs to 1", () => {
    expect(clampAnchorDay(1)).toBe(1);
    expect(clampAnchorDay(15.9)).toBe(15);
    expect(clampAnchorDay(28)).toBe(28);
    expect(clampAnchorDay(29)).toBe(28);
    expect(clampAnchorDay(30)).toBe(28);
    expect(clampAnchorDay(31)).toBe(28);
    expect(clampAnchorDay(0)).toBe(1);
    expect(clampAnchorDay(-10)).toBe(1);
    expect(clampAnchorDay(Number.NaN)).toBe(1);
    expect(clampAnchorDay(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampAnchorDay(Number.NEGATIVE_INFINITY)).toBe(1);
  });
});

describe("isValidCycleSlug", () => {
  it("accepts strictly valid YYYY-MM slugs and rejects malformed values", () => {
    expect(isValidCycleSlug("2026-01")).toBe(true);
    expect(isValidCycleSlug("2024-02")).toBe(true);
    expect(isValidCycleSlug("2026-12")).toBe(true);
    expect(isValidCycleSlug("0000-01")).toBe(true);
    expect(isValidCycleSlug("9999-12")).toBe(true);

    expect(isValidCycleSlug("2026-00")).toBe(false);
    expect(isValidCycleSlug("2026-13")).toBe(false);
    expect(isValidCycleSlug("999-12")).toBe(false);
    expect(isValidCycleSlug("10000-01")).toBe(false);
    expect(isValidCycleSlug("NaN-NaN")).toBe(false);
    expect(isValidCycleSlug("")).toBe(false);
    expect(isValidCycleSlug(null)).toBe(false);
    expect(isValidCycleSlug(undefined)).toBe(false);
  });
});

describe("getCurrentCycleSlug", () => {
  it("formats UTC dates including leap-day and month-end boundaries", () => {
    expect(getCurrentCycleSlug(new Date("2024-02-29T23:59:59.999Z"))).toBe(
      "2024-02",
    );
    expect(getCurrentCycleSlug(new Date("2024-03-01T00:00:00.000Z"))).toBe(
      "2024-03",
    );
    expect(getCurrentCycleSlug(new Date("2026-12-31T23:59:59.999Z"))).toBe(
      "2026-12",
    );
    expect(getCurrentCycleSlug(new Date("2027-01-01T00:00:00.000Z"))).toBe(
      "2027-01",
    );
  });

  it("zero-pads sub-1000 years and falls back cleanly on invalid Date", () => {
    const year500 = new Date(0);
    year500.setUTCFullYear(500, 0, 15);
    expect(getCurrentCycleSlug(year500)).toBe("0500-01");

    const invalidResult = getCurrentCycleSlug(new Date("invalid-date"));
    expect(isValidCycleSlug(invalidResult)).toBe(true);
  });
});

describe("parseCycleParam", () => {
  it("prefers valid raw param, then valid fallback, then current UTC cycle", () => {
    expect(parseCycleParam("2026-05", "2026-01")).toBe("2026-05");
    expect(parseCycleParam("bad", "2026-01")).toBe("2026-01");
    expect(isValidCycleSlug(parseCycleParam("bad", "also-bad"))).toBe(true);
  });
});

describe("stepCycleSlug", () => {
  it("rolls cleanly across year boundaries and leap-year February", () => {
    expect(stepCycleSlug("2024-01", 1)).toBe("2024-02");
    expect(stepCycleSlug("2024-02", 1)).toBe("2024-03");
    expect(stepCycleSlug("2026-12", 1)).toBe("2027-01");
    expect(stepCycleSlug("2026-01", -1)).toBe("2025-12");
    expect(stepCycleSlug("2026-12", -12)).toBe("2025-12");
    expect(stepCycleSlug("2026-12", 0)).toBe("2026-12");
    expect(stepCycleSlug("2026-12", 1.9)).toBe("2027-01");
  });

  it("handles NaN, Infinity, and -Infinity deltaMonths without producing NaN-NaN", () => {
    expect(stepCycleSlug("2026-12", Number.NaN)).toBe("2026-12");
    expect(stepCycleSlug("2026-12", Number.POSITIVE_INFINITY)).toBe("2026-12");
    expect(stepCycleSlug("2026-12", Number.NEGATIVE_INFINITY)).toBe("2026-12");
  });

  it("avoids Date.UTC 0..99 1900-offset bug, pads sub-1000 years, and clamps boundaries", () => {
    expect(stepCycleSlug("0050-01", 1)).toBe("0050-02");
    expect(stepCycleSlug("1000-01", -1)).toBe("0999-12");
    expect(stepCycleSlug("0000-01", -1)).toBe("0000-01");
    expect(stepCycleSlug("9999-12", 1)).toBe("9999-12");
    expect(stepCycleSlug("2026-12", 1e12)).toBe("9999-12");
    expect(stepCycleSlug("2026-12", -1e12)).toBe("0000-01");
  });
});
