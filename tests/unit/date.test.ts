import { describe, expect, it } from "vitest";
import { formatShortDate } from "@/utils/date";

describe("formatShortDate", () => {
  it("formats standard ISO date-only strings and UTC timestamps in UTC", () => {
    expect(formatShortDate("2026-12-15")).toBe("Dec 15, 2026");
    expect(formatShortDate(" 2026-01-05 ")).toBe("Jan 5, 2026");
    expect(formatShortDate("2026-12-31T23:59:59.999Z")).toBe("Dec 31, 2026");
    expect(formatShortDate("2027-01-01T00:00:00.000Z")).toBe("Jan 1, 2027");
  });

  it("handles leap-year boundaries and rejects impossible calendar dates instead of rolling over", () => {
    expect(formatShortDate("2024-02-29")).toBe("Feb 29, 2024");
    expect(formatShortDate("2000-02-29")).toBe("Feb 29, 2000");

    expect(formatShortDate("2025-02-29")).toBe("2025-02-29");
    expect(formatShortDate("2025-02-29", "—")).toBe("—");
    expect(formatShortDate("1900-02-29", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2026-04-31", "Invalid")).toBe("Invalid");
    expect(formatShortDate("2026-06-31")).toBe("2026-06-31");
    expect(formatShortDate("2026-02-30T12:00:00Z", "N/A")).toBe("N/A");
    expect(formatShortDate("2026-00-10", "N/A")).toBe("N/A");
    expect(formatShortDate("2026-13-01", "N/A")).toBe("N/A");
    expect(formatShortDate("2026-01-00", "N/A")).toBe("N/A");
  });

  it("parses naive ISO timestamps as UTC to avoid timezone and DST day shifts", () => {
    expect(formatShortDate("2026-12-15T00:00:00")).toBe("Dec 15, 2026");
    expect(formatShortDate("2026-12-15T00:00:00.000")).toBe("Dec 15, 2026");
    expect(formatShortDate("2026-12-15 00:00:00")).toBe("Dec 15, 2026");
    expect(formatShortDate("2026-03-08T02:30:00")).toBe("Mar 8, 2026");
    expect(formatShortDate("2026-11-01T01:30:00")).toBe("Nov 1, 2026");
  });

  it("preserves explicit timezone offsets when converting to UTC date", () => {
    expect(formatShortDate("2026-12-15T01:00:00+08:00")).toBe("Dec 14, 2026");
    expect(formatShortDate("2026-12-14T23:00:00-05:00")).toBe("Dec 15, 2026");
    expect(formatShortDate("2024-02-29T23:30:00-05:00")).toBe("Mar 1, 2024");
    expect(formatShortDate("2026-12-15 10:30:00+00")).toBe("Dec 15, 2026");
  });

  it("returns fallback or original string for empty, whitespace, and malformed inputs", () => {
    expect(formatShortDate("")).toBe("");
    expect(formatShortDate("", "—")).toBe("—");
    expect(formatShortDate("   ", "—")).toBe("—");
    expect(formatShortDate("not-a-date")).toBe("not-a-date");
    expect(formatShortDate("not-a-date", "Unknown")).toBe("Unknown");
    expect(formatShortDate("2026-12-15T25:00:00", "Invalid")).toBe("Invalid");
  });
});
