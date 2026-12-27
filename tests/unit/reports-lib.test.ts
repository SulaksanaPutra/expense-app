import { describe, expect, it } from "vitest";
import { ValidationDomainError } from "@/lib/errors";
import {
  REPORT_DATASET_REGISTRY,
  deriveReportColumns,
  deriveReportFilters,
  getDatasetDefinition,
  type ReportSpec,
} from "@/lib/transform/report-dataset-registry";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { resolveTimeWindowCycles } from "@/lib/transform/report-time-window";
import {
  EXPENSE_CATEGORY,
  REPORT_COLUMN_TYPE,
  REPORT_DATASET,
  REPORT_ENTITY_TYPE,
  REPORT_FILTER_CONTROL,
  REPORT_GROUP_BY,
  REPORT_LOCK_AGGREGATE_STATE,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
} from "@/types";

function makeBaseSpec(overrides: Partial<ReportSpec> = {}): ReportSpec {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

describe("Dataset Registry (EXPENSE_REPORTS)", () => {
  it("registers EXPENSE_REPORTS with canonical RPC, filters, metrics, KPIs, and hydration keys", () => {
    const def = getDatasetDefinition(REPORT_DATASET.EXPENSE_REPORTS);
    expect(def).toBe(REPORT_DATASET_REGISTRY[REPORT_DATASET.EXPENSE_REPORTS]);
    expect(def.executionRpc).toBe("run_expense_report_query");
    expect(def.sourceTable).toBe("expense_reports");
    expect(def.allowedGroupBy).toHaveLength(6);
    expect(def.allowedMetrics).toEqual([
      REPORT_METRIC.SUM_AMOUNT,
      REPORT_METRIC.COUNT,
      REPORT_METRIC.AVG_AMOUNT,
      REPORT_METRIC.MAX_EXPENSE_DATE,
    ]);
    expect(def.filters.map((f) => f.control)).toEqual([
      REPORT_FILTER_CONTROL.DATE_RANGE,
      REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
      REPORT_FILTER_CONTROL.MEMBER_SELECT,
      REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
      REPORT_FILTER_CONTROL.BOOLEAN,
      REPORT_FILTER_CONTROL.SEARCH,
    ]);
    expect(def.hydrationKeys).toEqual([
      { columnKey: "groupId", entityType: REPORT_ENTITY_TYPE.GROUP },
      { columnKey: "paidById", entityType: REPORT_ENTITY_TYPE.USER },
    ]);
  });

  it("derives exact columns for itemized (0 groupBy) and grouped (1..3 groupBy) specs", () => {
    const itemizedColumns = deriveReportColumns(
      makeBaseSpec({ groupBy: [], metrics: [] }),
    );
    expect(itemizedColumns.map((c) => c.key)).toEqual([
      "expenseDate",
      "description",
      "groupId",
      "category",
      "paidById",
      "splitMethod",
      "amountCents",
      "isLocked",
    ]);
    const amountCol = itemizedColumns.find((c) => c.key === "amountCents");
    expect(amountCol?.type).toBe(REPORT_COLUMN_TYPE.MONEY);
    expect(amountCol?.currencyKey).toBe("currency");

    const grouped1 = deriveReportColumns(
      makeBaseSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
      }),
    );
    expect(grouped1.map((c) => c.key)).toEqual([
      "category",
      "currency",
      "sumAmountCents",
      "count",
      "lockState",
    ]);
    expect(grouped1.find((c) => c.key === "lockState")?.type).toBe(
      REPORT_COLUMN_TYPE.BADGE,
    );

    const grouped3WithLock = deriveReportColumns(
      makeBaseSpec({
        groupBy: [
          REPORT_GROUP_BY.GROUP_ID,
          REPORT_GROUP_BY.PAID_BY,
          REPORT_GROUP_BY.IS_LOCKED,
        ],
        metrics: [
          REPORT_METRIC.SUM_AMOUNT,
          REPORT_METRIC.AVG_AMOUNT,
          REPORT_METRIC.MAX_EXPENSE_DATE,
        ],
      }),
    );
    expect(grouped3WithLock.map((c) => c.key)).toEqual([
      "groupId",
      "paidById",
      "isLocked",
      "currency",
      "sumAmountCents",
      "avgAmountCents",
      "maxExpenseDate",
    ]);
    expect(
      grouped3WithLock.find((c) => c.key === "avgAmountCents")?.currencyKey,
    ).toBe("currency");
  });

  it("derives active inline filters reflecting spec filter state", () => {
    const filters = deriveReportFilters(
      makeBaseSpec({
        filters: {
          categories: [EXPENSE_CATEGORY.GROCERIES],
          splitMethods: [SPLIT_METHOD.EQUAL],
          isLocked: true,
          search: "market",
        },
        filterControls: [
          {
            key: "categories",
            label: "Categories",
            control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
          },
          {
            key: "paidByIds",
            label: "Paid By",
            control: REPORT_FILTER_CONTROL.MEMBER_SELECT,
          },
          {
            key: "splitMethods",
            label: "Split Method",
            control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
          },
          {
            key: "isLocked",
            label: "Locked Only",
            control: REPORT_FILTER_CONTROL.BOOLEAN,
          },
          {
            key: "search",
            label: "Search",
            control: REPORT_FILTER_CONTROL.SEARCH,
          },
        ],
      }),
    );
    expect(filters).toHaveLength(5);
    expect(filters.find((f) => f.key === "categories")?.activeValue).toBe(
      EXPENSE_CATEGORY.GROCERIES,
    );
    expect(filters.find((f) => f.key === "splitMethods")?.activeValue).toBe(
      SPLIT_METHOD.EQUAL,
    );
    expect(filters.find((f) => f.key === "isLocked")?.activeBoolean).toBe(true);
    expect(filters.find((f) => f.key === "search")?.activeValue).toBe("market");
  });
});

describe("Anchor-cycle timeWindow resolver", () => {
  it("resolves SINGLE_CYCLE, TRAILING_3_CYCLES, TRAILING_6_CYCLES, and YEAR_TO_DATE across year boundaries", () => {
    expect(
      resolveTimeWindowCycles("2026-02", REPORT_TIME_WINDOW.SINGLE_CYCLE),
    ).toEqual(["2026-02"]);

    expect(
      resolveTimeWindowCycles("2026-02", REPORT_TIME_WINDOW.TRAILING_3_CYCLES),
    ).toEqual(["2025-12", "2026-01", "2026-02"]);

    expect(
      resolveTimeWindowCycles("2026-01", REPORT_TIME_WINDOW.TRAILING_3_CYCLES),
    ).toEqual(["2025-11", "2025-12", "2026-01"]);

    expect(
      resolveTimeWindowCycles("2026-02", REPORT_TIME_WINDOW.TRAILING_6_CYCLES),
    ).toEqual([
      "2025-09",
      "2025-10",
      "2025-11",
      "2025-12",
      "2026-01",
      "2026-02",
    ]);

    expect(
      resolveTimeWindowCycles("2026-03", REPORT_TIME_WINDOW.YEAR_TO_DATE),
    ).toEqual(["2026-01", "2026-02", "2026-03"]);

    expect(
      resolveTimeWindowCycles("2026-01", REPORT_TIME_WINDOW.YEAR_TO_DATE),
    ).toEqual(["2026-01"]);

    expect(
      resolveTimeWindowCycles("2025-12", REPORT_TIME_WINDOW.TRAILING_3_CYCLES),
    ).toEqual(["2025-10", "2025-11", "2025-12"]);
  });

  it("throws ValidationDomainError on invalid anchor cycle slugs", () => {
    expect(() =>
      resolveTimeWindowCycles("2026-13", REPORT_TIME_WINDOW.SINGLE_CYCLE),
    ).toThrow(ValidationDomainError);
    expect(() =>
      resolveTimeWindowCycles("invalid", REPORT_TIME_WINDOW.YEAR_TO_DATE),
    ).toThrow(ValidationDomainError);
  });
});

describe("Deterministic Sample Data Preview generator", () => {
  it("produces deterministic flat rows and hydrated entities across 0..3 groupBy", () => {
    const itemizedSpec = makeBaseSpec({
      timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
      groupBy: [],
    });
    const first = generateSampleReportPreview(itemizedSpec, "2026-02");
    const second = generateSampleReportPreview(itemizedSpec, "2026-02");
    expect(first).toEqual(second);
    expect(first.rows.length).toBeGreaterThan(0);
    expect(first.entities.length).toBeGreaterThan(0);

    const groupedByCategory = generateSampleReportPreview(
      makeBaseSpec({
        groupBy: [REPORT_GROUP_BY.CATEGORY],
        sort: {
          field: REPORT_SORT_FIELD.SUM_AMOUNT,
          direction: REPORT_SORT_DIRECTION.DESC,
        },
      }),
      "2026-02",
    );
    const diningRows = groupedByCategory.rows.filter(
      (r) => r.category === EXPENSE_CATEGORY.DINING_SOCIAL,
    );
    expect(diningRows.map((r) => r.currency)).toEqual(["EUR", "USD"]);

    const groceriesUsd = groupedByCategory.rows.find(
      (r) => r.category === EXPENSE_CATEGORY.GROCERIES && r.currency === "USD",
    );
    expect(groceriesUsd?.lockState).toBe(REPORT_LOCK_AGGREGATE_STATE.PARTIAL);

    const groupedThreeDims = generateSampleReportPreview(
      makeBaseSpec({
        groupBy: [
          REPORT_GROUP_BY.GROUP_ID,
          REPORT_GROUP_BY.PAID_BY,
          REPORT_GROUP_BY.CATEGORY,
        ],
      }),
      "2026-02",
    );
    expect(groupedThreeDims.columns.map((c) => c.key)).toContain("groupId");
    expect(groupedThreeDims.columns.map((c) => c.key)).toContain("paidById");
    expect(groupedThreeDims.columns.map((c) => c.key)).toContain("category");
    expect(
      groupedThreeDims.rows.every((r) => typeof r.sumAmountCents === "number"),
    ).toBe(true);
  });
});
