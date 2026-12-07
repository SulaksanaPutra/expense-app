import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { cn } from "@/utils/cn";
import {
  ALL_GROUPS_VALUE,
  formatCycleLabel,
  formatCycleSlug,
  getCurrentCycleSlug,
  getCyclePickerOptions,
  isValidCycleSlug,
  parseCycleParam,
  stepCycleSlug,
} from "@/utils/cycles";
import {
  formatDateTime,
  formatInitials,
  formatMemberCount,
  formatMonthDay,
  formatMonthYear,
  formatPercentage,
  formatShareCount,
  formatShortDate,
  truncateDisplayLabel,
} from "@/utils/formatters";
import {
  formatCompactMinorUnits,
  formatMinorUnits,
  formatMinorUnitsDecimal,
  parseCurrencyInputToMinorUnits,
  parseSignedCurrencyInputToMinorUnits,
} from "@/utils/money";
import {
  computeSplitPreview,
  previewEqualSplit,
  previewExactSplit,
  previewPercentageSplit,
  previewSharesSplit,
} from "@/utils/split-preview";
import {
  buildShellHref,
  mergeShellSearchParams,
  parseGroupParam,
} from "@/utils/url-state";

const UTILS_DIR = path.resolve(__dirname, "../src/utils");

describe("client-safe utils boundary", () => {
  it("contains zero imports from src/lib/, src/services/, src/app/, or @supabase/*", () => {
    const files = fs
      .readdirSync(UTILS_DIR)
      .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"));

    expect(files.length).toBeGreaterThanOrEqual(7);

    const forbiddenPatterns = [
      /@\/lib\//,
      /@\/services\//,
      /@\/app\//,
      /@supabase\//,
      /from\s+["'][^"']*\/lib\//,
      /from\s+["'][^"']*\/services\//,
      /from\s+["'][^"']*\/app\//,
    ];

    for (const file of files) {
      const content = fs.readFileSync(path.join(UTILS_DIR, file), "utf8");
      for (const pattern of forbiddenPatterns) {
        expect(content, `${file} matched ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});

describe("cn helper", () => {
  it("merges truthy class names and skips falsy values", () => {
    expect(cn("px-4", false, null, undefined, "py-2", "text-sm")).toBe(
      "px-4 py-2 text-sm",
    );
  });
});

describe("money formatting and parsing", () => {
  it("formats minor units cleanly across currencies and signs", () => {
    expect(formatMinorUnits(18250, "USD")).toBe("$182.50");
    expect(formatMinorUnits(-500, "USD")).toBe("-$5.00");
    expect(formatMinorUnits(500, "USD", { showPlus: true })).toBe("+$5.00");
    expect(formatMinorUnits(1500, "JPY")).toBe("¥1,500");
    expect(formatMinorUnitsDecimal(18250, "USD")).toBe("182.50");
    expect(formatCompactMinorUnits(125_000_000, "USD")).toBe("$1.3M");
  });

  it("parses unsigned and signed currency strings without float drift", () => {
    expect(parseCurrencyInputToMinorUnits("4,500.50", "USD")).toBe(450050);
    expect(parseCurrencyInputToMinorUnits("1500", "JPY")).toBe(1500);
    expect(parseCurrencyInputToMinorUnits("15.5", "JPY")).toBeNull();
    expect(parseSignedCurrencyInputToMinorUnits("-25.50", "USD")).toBe(-2550);
  });
});

describe("cycles helpers", () => {
  it("validates, formats, parses, and steps cycle slugs", () => {
    expect(isValidCycleSlug("2026-12")).toBe(true);
    expect(isValidCycleSlug("2026-13")).toBe(false);
    expect(isValidCycleSlug("26-12")).toBe(false);

    const sampleDate = new Date(Date.UTC(2026, 11, 7));
    expect(formatCycleSlug(sampleDate)).toBe("2026-12");
    expect(getCurrentCycleSlug(sampleDate)).toBe("2026-12");

    expect(parseCycleParam("2026-05", "2026-01")).toBe("2026-05");
    expect(parseCycleParam("invalid", "2026-01")).toBe("2026-01");

    expect(stepCycleSlug("2026-01", -1)).toBe("2025-12");
    expect(stepCycleSlug("2026-12", 1)).toBe("2027-01");
    expect(formatCycleLabel("2026-12", "short")).toBe("Dec 2026");

    const options = getCyclePickerOptions("2026-12", 2, 1);
    expect(options.some((opt) => opt.value === "2026-12")).toBe(true);
  });
});

describe("url-state helpers", () => {
  it("parses group params and builds/merges shell hrefs", () => {
    expect(parseGroupParam(undefined)).toBe(ALL_GROUPS_VALUE);
    expect(parseGroupParam("  ")).toBe(ALL_GROUPS_VALUE);
    expect(parseGroupParam("grp-2", ["grp-1", "grp-2"])).toBe("grp-2");
    expect(parseGroupParam("grp-9", ["grp-1", "grp-2"])).toBe(ALL_GROUPS_VALUE);

    expect(
      buildShellHref(
        "/expenses",
        { group: "grp-1", cycle: "2026-12" },
        { category: "Dining", empty: null },
      ),
    ).toBe("/expenses?group=grp-1&cycle=2026-12&category=Dining");

    expect(
      mergeShellSearchParams("/dashboard", "group=grp-1&tab=overview", {
        cycle: "2026-11",
        group: null,
      }),
    ).toBe("/dashboard?tab=overview&cycle=2026-11");
  });
});

describe("shared display formatters", () => {
  it("formats dates, percentages, counts, initials, and truncated labels", () => {
    expect(formatShortDate("2026-12-07T14:30:00Z")).toBe("Dec 7, 2026");
    expect(formatShortDate("not-a-date")).toBe("—");
    expect(formatMonthDay("2026-12-07T14:30:00Z")).toBe("Dec 7");
    expect(formatMonthYear("2026-12-07T14:30:00Z")).toBe("December 2026");
    expect(formatDateTime("2026-12-07T14:30:00Z")).toContain("Dec 7, 2026");

    expect(formatPercentage(33.333, 1)).toBe("33.3%");
    expect(formatPercentage(50, 2)).toBe("50%");
    expect(formatPercentage(Number.NaN)).toBe("0%");

    expect(formatMemberCount(1)).toBe("1 member");
    expect(formatMemberCount(4)).toBe("4 members");
    expect(formatShareCount(1)).toBe("1 share");
    expect(formatShareCount(2.5)).toBe("2.5 shares");

    expect(formatInitials("Bayu Aksana")).toBe("BA");
    expect(formatInitials("Alex")).toBe("AL");
    expect(formatInitials("")).toBe("?");

    expect(truncateDisplayLabel("Apartment 4B Shared Ledger", 12)).toBe(
      "Apartment 4…",
    );
  });
});

describe("non-authoritative split preview helpers", () => {
  it("computes EQUAL split preview with deterministic payer-first penny rounding", () => {
    const result = previewEqualSplit(10000, ["u1", "u2", "u3"], "u2");
    expect(result.isBalanced).toBe(true);
    expect(result.allocatedCents).toBe(10000);
    expect(result.remainingCents).toBe(0);
    expect(result.lines).toEqual([
      { userId: "u1", shareCents: 3333, percentage: 33.33 },
      { userId: "u2", shareCents: 3334, percentage: 33.34 },
      { userId: "u3", shareCents: 3333, percentage: 33.33 },
    ]);
  });

  it("computes PERCENTAGE split preview for balanced and partial typing states", () => {
    const balanced = previewPercentageSplit(
      10001,
      [
        { userId: "u1", percentage: 50 },
        { userId: "u2", percentage: 50 },
      ],
      "u1",
    );
    expect(balanced.isBalanced).toBe(true);
    expect(balanced.allocatedCents).toBe(10001);
    expect(balanced.lines[0].shareCents).toBe(5001);
    expect(balanced.lines[1].shareCents).toBe(5000);

    const partial = previewPercentageSplit(10000, [
      { userId: "u1", percentage: 40 },
      { userId: "u2", percentage: 30 },
    ]);
    expect(partial.isBalanced).toBe(false);
    expect(partial.totalPercentage).toBe(70);
    expect(partial.allocatedCents).toBe(7000);
    expect(partial.remainingCents).toBe(3000);
  });

  it("computes SHARES split preview proportionally with residual cent conservation", () => {
    const result = previewSharesSplit(
      10000,
      [
        { userId: "u1", shares: 2 },
        { userId: "u2", shares: 1 },
      ],
      "u2",
    );
    expect(result.isBalanced).toBe(true);
    expect(result.totalShares).toBe(3);
    expect(result.allocatedCents).toBe(10000);
    expect(result.lines).toEqual([
      { userId: "u1", shareCents: 6666, percentage: 66.67 },
      { userId: "u2", shareCents: 3334, percentage: 33.33 },
    ]);
  });

  it("computes EXACT split preview and reports remaining cents while typing", () => {
    const unbalanced = previewExactSplit(5000, [
      { userId: "u1", exactCents: 2000 },
      { userId: "u2", exactCents: 2500 },
    ]);
    expect(unbalanced.isBalanced).toBe(false);
    expect(unbalanced.allocatedCents).toBe(4500);
    expect(unbalanced.remainingCents).toBe(500);

    const balanced = computeSplitPreview({
      method: "EXACT",
      amountCents: 5000,
      participants: [
        { userId: "u1", exactCents: 2000 },
        { userId: "u2", exactCents: 3000 },
      ],
    });
    expect(balanced.isBalanced).toBe(true);
    expect(balanced.remainingCents).toBe(0);
    expect(balanced.totalPercentage).toBe(100);
  });
});

describe("edge cases for formatters and split preview helpers", () => {
  it("handles null and undefined date inputs safely in formatters", () => {
    expect(formatShortDate(null)).toBe("—");
    expect(formatShortDate(undefined)).toBe("—");
    expect(formatMonthDay(null)).toBe("—");
    expect(formatMonthDay(undefined)).toBe("—");
    expect(formatMonthYear(null)).toBe("—");
    expect(formatMonthYear(undefined)).toBe("—");
    expect(formatDateTime(null)).toBe("—");
    expect(formatDateTime(undefined)).toBe("—");
    expect(formatPercentage(Number.POSITIVE_INFINITY)).toBe("0%");
    expect(formatMemberCount(-3)).toBe("0 members");
    expect(formatShareCount(Number.NaN)).toBe("0 shares");
  });

  it("handles zero amounts, empty participants, and non-finite inputs across all split preview modes", () => {
    for (const method of ["EQUAL", "PERCENTAGE", "SHARES", "EXACT"] as const) {
      const empty = computeSplitPreview({
        method,
        amountCents: 1000,
        participants: [],
      });
      expect(empty.lines).toEqual([]);
      expect(empty.allocatedCents).toBe(0);
      expect(empty.remainingCents).toBe(1000);
      expect(empty.isBalanced).toBe(false);
    }

    const zeroEqual = previewEqualSplit(0, ["u1", "u2"]);
    expect(zeroEqual.isBalanced).toBe(false);
    expect(zeroEqual.allocatedCents).toBe(0);
    expect(zeroEqual.lines).toEqual([
      { userId: "u1", shareCents: 0, percentage: 50 },
      { userId: "u2", shareCents: 0, percentage: 50 },
    ]);

    const nanEqual = previewEqualSplit(Number.NaN, ["u1"]);
    expect(nanEqual.totalCents).toBe(0);
    expect(nanEqual.isBalanced).toBe(false);

    const invalidPct = previewPercentageSplit(10000, [
      { userId: "u1", percentage: -10 },
      { userId: "u2", percentage: Number.NaN },
      { userId: "u3", percentage: Number.POSITIVE_INFINITY },
    ]);
    expect(invalidPct.isBalanced).toBe(false);
    expect(invalidPct.allocatedCents).toBe(0);
    expect(invalidPct.remainingCents).toBe(10000);

    const zeroShares = previewSharesSplit(10000, [
      { userId: "u1", shares: 0 },
      { userId: "u2", shares: -2 },
    ]);
    expect(zeroShares.isBalanced).toBe(false);
    expect(zeroShares.allocatedCents).toBe(0);
    expect(zeroShares.remainingCents).toBe(10000);

    // Regression test for [QA-001]: tiny positive share weights (< 0.00005) must not divide by BigInt(0)
    const tinyShares = previewSharesSplit(10000, [
      { userId: "u1", shares: 0.00001 },
      { userId: "u2", shares: 0.00001 },
    ]);
    expect(tinyShares.isBalanced).toBe(false);
    expect(tinyShares.allocatedCents).toBe(0);
    expect(tinyShares.remainingCents).toBe(10000);
    expect(tinyShares.lines).toEqual([
      { userId: "u1", shareCents: 0, percentage: 0 },
      { userId: "u2", shareCents: 0, percentage: 0 },
    ]);

    const nanExact = previewExactSplit(0, [
      { userId: "u1", exactCents: Number.NaN },
      { userId: "u2", exactCents: Number.POSITIVE_INFINITY },
    ]);
    expect(nanExact.isBalanced).toBe(false);
    expect(nanExact.allocatedCents).toBe(0);
    expect(nanExact.remainingCents).toBe(0);
  });
});
