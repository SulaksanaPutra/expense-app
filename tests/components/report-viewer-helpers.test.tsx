import { describe, expect, it } from "vitest";
import {
  areReportInlineFiltersEqual,
  buildReportFilterUrl,
  createReportRunQueryString,
  formatGroupingSummary,
  formatReportDateCell,
  formatReportNumberCell,
  formatSyncedTimestamp,
  formatTimeWindowLabel,
  getReportColumnAlignClass,
  indexReportEntities,
  parseReportUrlFilters,
  resolveReportSortField,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

const DEFAULT_FILTERS = {
  categories: ["Groceries", "Dining & Social"],
  paidById: "usr-1",
  splitMethod: "EQUAL",
  isLocked: true as boolean | null,
  searchQuery: "rent",
};

describe("report-viewer-helpers edge cases", () => {
  it("disambiguates colliding entity IDs across USER and GROUP while preserving first-seen bare key", () => {
    const map = indexReportEntities([
      {
        entityType: "USER",
        id: "shared-id",
        label: "Alice",
        secondaryLabel: "alice@example.com",
        avatarUrl: null,
      },
      {
        entityType: "GROUP",
        id: "shared-id",
        label: "Apartment 4B",
        secondaryLabel: "USD",
        avatarUrl: null,
      },
    ]);

    expect(map.get("USER:shared-id")?.label).toBe("Alice");
    expect(map.get("GROUP:shared-id")?.label).toBe("Apartment 4B");
    expect(map.get("shared-id")?.label).toBe("Alice");
  });

  it("maps known sort columns and passes through unknown column keys unchanged", () => {
    expect(resolveReportSortField("expenseDate")).toBe("expense_date");
    expect(resolveReportSortField("sumAmountCents")).toBe("SUM_AMOUNT");
    expect(resolveReportSortField("lockState")).toBe("is_locked");
    expect(resolveReportSortField("customMetric")).toBe("customMetric");
  });

  it("formats dates, numbers, and synced timestamps gracefully for invalid and non-finite values", () => {
    expect(formatReportDateCell("")).toBe("—");
    expect(formatReportDateCell("   ")).toBe("—");
    expect(formatReportDateCell(null)).toBe("—");
    expect(formatReportDateCell("not-a-date")).toBe("not-a-date");
    expect(formatReportDateCell("2026-12-14T00:00:00.000Z")).toBe(
      "Dec 14, 2026",
    );

    expect(formatReportNumberCell(Number.NaN)).toBe("—");
    expect(formatReportNumberCell(Number.POSITIVE_INFINITY)).toBe("—");
    expect(formatReportNumberCell("42")).toBe("—");
    expect(formatReportNumberCell(12500)).toBe("12,500");

    expect(formatSyncedTimestamp(null)).toBe("Sync pending");
    expect(formatSyncedTimestamp("invalid-iso")).toBe("Sync pending");
    expect(formatSyncedTimestamp("2026-12-14T15:30:00.000Z")).toContain(
      "Last synced",
    );
    expect(formatSyncedTimestamp("2026-12-14T15:30:00.000Z")).toContain("UTC");
  });

  it("computes column alignment classes and grouping/time-window labels", () => {
    expect(
      getReportColumnAlignClass({
        key: "a",
        label: "A",
        type: "STRING",
        align: "RIGHT",
        sortable: true,
      }),
    ).toBe("text-right");
    expect(
      getReportColumnAlignClass({
        key: "b",
        label: "B",
        type: "MONEY",
        sortable: true,
      }),
    ).toBe("text-right");
    expect(
      getReportColumnAlignClass({
        key: "c",
        label: "C",
        type: "BOOLEAN",
        sortable: false,
      }),
    ).toBe("text-center");
    expect(
      getReportColumnAlignClass({
        key: "d",
        label: "D",
        type: "STRING",
        sortable: false,
      }),
    ).toBe("text-left");

    expect(formatGroupingSummary([])).toBe("Itemized expenses");
    expect(formatGroupingSummary(["UNKNOWN_DIM"])).toBe(
      "Grouped by UNKNOWN_DIM",
    );
    expect(formatTimeWindowLabel("UNKNOWN_WINDOW")).toBe("UNKNOWN_WINDOW");
  });

  it("round-trips URL filters, preserves unrelated params/hash, and handles tri-state isLocked & empty clears", () => {
    const cleared = parseReportUrlFilters(
      "?categories=&paidById=&splitMethod=&isLocked=all&search=",
      DEFAULT_FILTERS,
    );
    expect(cleared.hasUrlOverrides).toBe(true);
    expect(cleared.filters).toEqual({
      date: "",
      dateFrom: "",
      dateTo: "",
      categories: [],
      paidById: "",
      paidByIds: [],
      splitMethod: "",
      splitMethods: [],
      isLocked: null,
      searchQuery: "",
    });

    const garbageLocked = parseReportUrlFilters(
      "?isLocked=maybe",
      DEFAULT_FILTERS,
    );
    expect(garbageLocked.filters.isLocked).toBe(true);
    expect(garbageLocked.hasUrlOverrides).toBe(false);

    const rebuilt = buildReportFilterUrl(
      "/reports/tpl-1?group=grp-1&cycle=2026-12#summary",
      cleared.filters,
      DEFAULT_FILTERS,
    );
    expect(rebuilt).toContain("/reports/tpl-1?");
    expect(rebuilt).toContain("group=grp-1");
    expect(rebuilt).toContain("cycle=2026-12");
    expect(rebuilt).toContain("isLocked=all");
    expect(rebuilt).toContain("#summary");

    const reset = buildReportFilterUrl(
      rebuilt,
      DEFAULT_FILTERS,
      DEFAULT_FILTERS,
    );
    expect(reset).toBe("/reports/tpl-1?group=grp-1&cycle=2026-12#summary");
    expect(
      areReportInlineFiltersEqual(DEFAULT_FILTERS, { ...DEFAULT_FILTERS }),
    ).toBe(true);
  });

  it("includes date, dateFrom, and dateTo in createReportRunQueryString and emits empty clears when defaults are set", () => {
    const withDates = createReportRunQueryString({
      activeGroupId: "grp-1",
      cycle: "2026-12",
      date: " 2026-12-10 ",
      dateFrom: "2026-12-01",
      dateTo: "2026-12-31",
      categories: [],
      paidById: "",
      paidByIds: [],
      splitMethod: "",
      splitMethods: [],
      isLocked: null,
      searchQuery: "",
      sortField: "expense_date",
      sortDirection: "DESC",
      page: 1,
      pageSize: 25,
    });
    const parsedWithDates = new URLSearchParams(withDates);
    expect(parsedWithDates.get("date")).toBe("2026-12-10");
    expect(parsedWithDates.get("dateFrom")).toBe("2026-12-01");
    expect(parsedWithDates.get("dateTo")).toBe("2026-12-31");

    const clearedDefaults = createReportRunQueryString({
      activeGroupId: "grp-1",
      cycle: "2026-12",
      date: "",
      dateFrom: "",
      dateTo: "",
      categories: [],
      paidById: "",
      paidByIds: [],
      splitMethod: "",
      splitMethods: [],
      isLocked: null,
      searchQuery: "",
      sortField: "expense_date",
      sortDirection: "DESC",
      page: 1,
      pageSize: 25,
      defaults: {
        date: "2026-12-10",
        dateFrom: "2026-12-01",
        dateTo: "2026-12-31",
      },
    });
    const parsedCleared = new URLSearchParams(clearedDefaults);
    expect(parsedCleared.get("date")).toBe("");
    expect(parsedCleared.get("dateFrom")).toBe("");
    expect(parsedCleared.get("dateTo")).toBe("");
  });
});
