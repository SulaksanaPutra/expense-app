import { describe, expect, it } from "vitest";
import { isValidIsoDate, isValidIsoDateOrDateTime } from "@/lib/validation/iso-date";

describe("ISO date validation helpers", () => {
  it("accepts valid calendar dates and rejects impossible dates", () => {
    expect(isValidIsoDate("2026-02-28")).toBe(true);
    expect(isValidIsoDate("2024-02-29")).toBe(true);
    expect(isValidIsoDate("2026-02-29")).toBe(false);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
    expect(isValidIsoDate("not-a-date")).toBe(false);
  });

  it("accepts ISO dates and RFC3339 timestamps", () => {
    expect(isValidIsoDateOrDateTime("2026-12-16")).toBe(true);
    expect(isValidIsoDateOrDateTime("2026-12-16T08:30:00.000Z")).toBe(true);
    expect(isValidIsoDateOrDateTime("2026-12-16T08:30:00+08:00")).toBe(true);
    expect(isValidIsoDateOrDateTime("2026-02-30T08:30:00Z")).toBe(false);
  });
});
