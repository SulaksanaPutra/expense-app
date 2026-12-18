import { describe, expect, it } from "vitest";
import {
  buildPaginationMeta,
  DEFAULT_PAGE_SIZE,
  getPaginationRange,
  MAX_PAGE_SIZE,
} from "@/lib/api/pagination";

describe("getPaginationRange", () => {
  it("returns default range when called with no arguments", () => {
    expect(getPaginationRange()).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      from: 0,
      to: DEFAULT_PAGE_SIZE - 1,
    });
  });

  it("clamps defaultPageSize to maxPageSize when maxPageSize is smaller", () => {
    expect(getPaginationRange(undefined, { maxPageSize: 10 })).toEqual({
      page: 1,
      pageSize: 10,
      from: 0,
      to: 9,
    });

    expect(
      getPaginationRange(undefined, { defaultPageSize: 50, maxPageSize: 12 }),
    ).toEqual({
      page: 1,
      pageSize: 12,
      from: 0,
      to: 11,
    });
  });

  it("handles NaN, Infinity, zero, negative, and oversized page values safely", () => {
    expect(
      getPaginationRange({
        page: Number.NaN,
        pageSize: Number.POSITIVE_INFINITY,
      }),
    ).toEqual({
      page: 1,
      pageSize: DEFAULT_PAGE_SIZE,
      from: 0,
      to: DEFAULT_PAGE_SIZE - 1,
    });

    expect(getPaginationRange({ page: -5, pageSize: 0 })).toEqual({
      page: 1,
      pageSize: 1,
      from: 0,
      to: 0,
    });

    const huge = getPaginationRange({ page: 1e30, pageSize: 20 });
    expect(Number.isSafeInteger(huge.from)).toBe(true);
    expect(Number.isSafeInteger(huge.to)).toBe(true);
    expect(huge.to - huge.from).toBe(19);
  });
});

describe("buildPaginationMeta", () => {
  it("clamps page to totalPages and respects maxPageSize < defaultPageSize", () => {
    expect(buildPaginationMeta(25, 10, undefined, { maxPageSize: 10 })).toEqual(
      {
        page: 3,
        pageSize: 10,
        totalItems: 25,
        totalPages: 3,
        hasNextPage: false,
        hasPreviousPage: true,
      },
    );

    expect(buildPaginationMeta(0, 5, 200)).toEqual({
      page: 1,
      pageSize: MAX_PAGE_SIZE,
      totalItems: 0,
      totalPages: 1,
      hasNextPage: false,
      hasPreviousPage: false,
    });
  });

  it("sanitizes non-finite and negative totalItems", () => {
    expect(buildPaginationMeta(Number.NaN, 1, 20).totalItems).toBe(0);
    expect(
      buildPaginationMeta(Number.POSITIVE_INFINITY, 1, 20).totalItems,
    ).toBe(0);
    expect(buildPaginationMeta(-42, 1, 20).totalItems).toBe(0);
  });
});
