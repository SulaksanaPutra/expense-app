import { describe, expect, it, vi } from "vitest";
import { formatShortDate } from "@/utils/date";

describe("formatShortDate (mutation)", () => {
  it("handles non-string inputs with and without fallback", () => {
    expect(formatShortDate(null as unknown as string)).toBe("");
    expect(formatShortDate(undefined as unknown as string, "N/A")).toBe("N/A");
    expect(formatShortDate(123 as unknown as string, "fallback")).toBe(
      "fallback",
    );
  });

  it("handles empty and whitespace-only strings", () => {
    expect(formatShortDate("")).toBe("");
    expect(formatShortDate("   ")).toBe("   ");
    expect(formatShortDate("   ", "Empty")).toBe("Empty");
  });

  it("rejects impossible ISO calendar dates including trimmed strings and time suffixes", () => {
    expect(formatShortDate("2026-02-30")).toBe("2026-02-30");
    expect(formatShortDate("2026-02-30", "Invalid")).toBe("Invalid");
    expect(formatShortDate("  2026-02-30  ", "Invalid")).toBe("Invalid");
    expect(formatShortDate("  2026-04-31  ", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2026-02-29", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2024-02-29")).toBe("Feb 29, 2024");
    expect(formatShortDate("2026-13-01", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2026-00-10", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2026-04-31", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2026-02-30T10:00:00Z", "Bad")).toBe("Bad");
    expect(formatShortDate("2026-02-30 10:00:00", "Bad")).toBe("Bad");
  });

  it("normalizes naive ISO datetimes to UTC and formats valid dates", () => {
    expect(formatShortDate("  2026-01-05  ")).toBe("Jan 5, 2026");
    expect(formatShortDate("2026-03-15 23:30")).toBe("Mar 15, 2026");
    expect(formatShortDate("2026-03-15T23:30:45")).toBe("Mar 15, 2026");
    expect(formatShortDate("2026-03-15 23:30:45.123")).toBe("Mar 15, 2026");
    expect(formatShortDate("2026-03-15T23:30:00-05:00")).toBe("Mar 16, 2026");
    expect(formatShortDate("2026-03-15X23:30", "Bad")).toBe("Bad");
    expect(formatShortDate("2026-03-15 23:30 suffix", "Bad")).toBe("Bad");
  });

  it("returns fallback or original string for unparseable non-ISO strings", () => {
    expect(formatShortDate("not-a-date")).toBe("not-a-date");
    expect(formatShortDate("not-a-date", "Unknown")).toBe("Unknown");
    expect(formatShortDate("x2026-02-30", "Invalid")).toBe("Invalid");
  });

  it("normalizes only strictly formatted naive ISO datetimes with UTC suffix", () => {
    const RealDate = globalThis.Date;
    const seen: Array<string | number | Date> = [];
    const spy = vi
      .spyOn(globalThis, "Date")
      .mockImplementation(function DateProxy(
        value?: string | number | Date,
      ): Date {
        if (value !== undefined) {
          seen.push(value);
          return new RealDate(value);
        }
        return new RealDate();
      } as unknown as typeof Date);

    try {
      seen.length = 0;
      formatShortDate("2026-03-15 23:30");
      expect(seen[1]).toBe("2026-03-15T23:30Z");

      seen.length = 0;
      formatShortDate("2026-03-15T23:30:45");
      expect(seen[1]).toBe("2026-03-15T23:30:45Z");

      seen.length = 0;
      formatShortDate("2026-03-15 23:30:45.123");
      expect(seen[1]).toBe("2026-03-15T23:30:45.123Z");

      seen.length = 0;
      formatShortDate("2026-03-15T23:30:45.");
      expect(seen[1]).toBe("2026-03-15T23:30:45.");

      seen.length = 0;
      formatShortDate("x2026-03-15T23:30");
      expect(seen[0]).toBe("x2026-03-15T23:30");

      seen.length = 0;
      formatShortDate("2026-3-15T23:30");
      expect(seen[0]).toBe("2026-3-15T23:30");

      seen.length = 0;
      formatShortDate("2026-03-15T2:30");
      expect(seen[1]).toBe("2026-03-15T2:30");

      seen.length = 0;
      formatShortDate("2026-03-15T23:3");
      expect(seen[1]).toBe("2026-03-15T23:3");

      seen.length = 0;
      formatShortDate("2026-03-15T23:30:4");
      expect(seen[1]).toBe("2026-03-15T23:30:4");
    } finally {
      spy.mockRestore();
    }
  });
});
