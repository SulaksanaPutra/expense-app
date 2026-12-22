import { describe, expect, it } from "vitest";
import type { ReportSpecRequest } from "@/dto/report-templates";
import { EXPENSE_CATEGORY, SPLIT_METHOD } from "@/types/expenses";
import {
  REPORT_DATASET,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
} from "@/types/report-templates";
import {
  applyDeterministicOptionChange,
  buildDeterministicOptionCatalog,
  reconcileReportSpecBehavior,
} from "@/app/(app)/reports/utils/ai-report-deterministic-catalog";

function makeBaseSpec(
  overrides: Partial<ReportSpecRequest> = {},
): ReportSpecRequest {
  return {
    schemaVersion: 1,
    dataset: REPORT_DATASET.EXPENSE_REPORTS,
    timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
    groupBy: [],
    metrics: [],
    filters: {},
    filterControls: [],
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

describe("ai-report-deterministic-catalog", () => {
  describe("reconcileReportSpecBehavior", () => {
    it("deduplicates and caps groupBy at 3 dimensions and metrics at 4", () => {
      const reconciled = reconcileReportSpecBehavior(
        makeBaseSpec({
          groupBy: [
            REPORT_GROUP_BY.CATEGORY,
            REPORT_GROUP_BY.CATEGORY,
            REPORT_GROUP_BY.PAID_BY,
            REPORT_GROUP_BY.CYCLE_SLUG,
            REPORT_GROUP_BY.SPLIT_METHOD,
          ],
          metrics: [
            REPORT_METRIC.SUM_AMOUNT,
            REPORT_METRIC.SUM_AMOUNT,
            REPORT_METRIC.COUNT,
            REPORT_METRIC.AVG_AMOUNT,
            REPORT_METRIC.MAX_EXPENSE_DATE,
          ],
        }),
      );

      expect(reconciled.groupBy).toEqual([
        REPORT_GROUP_BY.CATEGORY,
        REPORT_GROUP_BY.PAID_BY,
        REPORT_GROUP_BY.CYCLE_SLUG,
      ]);
      expect(reconciled.metrics).toHaveLength(4);
      expect(reconciled.metrics).toEqual([
        REPORT_METRIC.SUM_AMOUNT,
        REPORT_METRIC.COUNT,
        REPORT_METRIC.AVG_AMOUNT,
        REPORT_METRIC.MAX_EXPENSE_DATE,
      ]);
    });

    it("defaults metrics to SUM_AMOUNT when grouped with no metrics selected", () => {
      const reconciled = reconcileReportSpecBehavior(
        makeBaseSpec({
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [],
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
        }),
      );

      expect(reconciled.metrics).toEqual([REPORT_METRIC.SUM_AMOUNT]);
      expect(reconciled.sort.field).toBe(REPORT_SORT_FIELD.SUM_AMOUNT);
      expect(reconciled.sort.direction).toBe(REPORT_SORT_DIRECTION.DESC);
    });

    it("reconciles invalid grouped sort fields back to a valid metric sort field", () => {
      const reconciled = reconcileReportSpecBehavior(
        makeBaseSpec({
          groupBy: [REPORT_GROUP_BY.PAID_BY],
          metrics: [REPORT_METRIC.COUNT, REPORT_METRIC.AVG_AMOUNT],
          sort: {
            field: REPORT_SORT_FIELD.AMOUNT_CENTS,
            direction: REPORT_SORT_DIRECTION.ASC,
          },
        }),
      );

      expect(reconciled.sort.field).toBe(REPORT_SORT_FIELD.COUNT);
      expect(reconciled.sort.direction).toBe(REPORT_SORT_DIRECTION.ASC);
    });

    it("reconciles invalid itemized sort fields back to expense_date", () => {
      const reconciled = reconcileReportSpecBehavior(
        makeBaseSpec({
          groupBy: [],
          metrics: [],
          sort: {
            field: REPORT_SORT_FIELD.SUM_AMOUNT,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
        }),
      );

      expect(reconciled.sort.field).toBe(REPORT_SORT_FIELD.EXPENSE_DATE);
      expect(reconciled.sort.direction).toBe(REPORT_SORT_DIRECTION.DESC);
    });

    it("trims whitespace search filters and drops empty filter arrays", () => {
      const reconciled = reconcileReportSpecBehavior(
        makeBaseSpec({
          filters: {
            categories: [],
            paidByIds: [],
            splitMethods: [],
            search: "   Trader Joe's   ",
          },
        }),
      );

      expect(reconciled.filters.categories).toBeUndefined();
      expect(reconciled.filters.paidByIds).toBeUndefined();
      expect(reconciled.filters.splitMethods).toBeUndefined();
      expect(reconciled.filters.search).toBe("Trader Joe's");
    });
  });

  describe("buildDeterministicOptionCatalog", () => {
    it("returns all filter and behavior groups with expected selection modes", () => {
      const catalog = buildDeterministicOptionCatalog(
        makeBaseSpec({
          filters: {
            categories: [EXPENSE_CATEGORY.GROCERIES],
            paidByIds: ["payer-1"],
            splitMethods: [SPLIT_METHOD.EQUAL],
            isLocked: true,
            search: "coffee",
          },
          timeWindow: REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
          groupBy: [REPORT_GROUP_BY.CATEGORY],
          metrics: [REPORT_METRIC.SUM_AMOUNT, REPORT_METRIC.COUNT],
          sort: {
            field: REPORT_SORT_FIELD.SUM_AMOUNT,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
        }),
        {
          availablePayers: [
            { id: "payer-1", label: "Alex Rivera" },
            { id: "payer-2", label: "Sam Chen" },
          ],
          inferredKeys: {
            categories: [EXPENSE_CATEGORY.GROCERIES],
            timeWindow: [REPORT_TIME_WINDOW.TRAILING_3_CYCLES],
          },
        },
      );

      expect(catalog.filters.map((g) => g.key)).toEqual([
        "categories",
        "paidByIds",
        "splitMethods",
        "isLocked",
        "search",
      ]);
      expect(catalog.behaviors.map((g) => g.key)).toEqual([
        "timeWindow",
        "groupBy",
        "metrics",
        "sortField",
        "sortDirection",
      ]);

      const categoriesGroup = catalog.filters.find(
        (g) => g.key === "categories",
      );
      expect(categoriesGroup?.section).toBe("filter");
      expect(categoriesGroup?.selectionMode).toBe("multi");
      const groceries = categoriesGroup?.options.find(
        (opt) => opt.value === EXPENSE_CATEGORY.GROCERIES,
      );
      expect(groceries?.selected).toBe(true);
      expect(groceries?.inferred).toBe(true);

      const payersGroup = catalog.filters.find((g) => g.key === "paidByIds");
      expect(payersGroup?.options).toHaveLength(2);
      expect(payersGroup?.options[0]).toMatchObject({
        value: "payer-1",
        label: "Alex Rivera",
        selected: true,
      });

      const lockGroup = catalog.filters.find((g) => g.key === "isLocked");
      expect(lockGroup?.selectionMode).toBe("toggle");
      expect(
        lockGroup?.options.find((opt) => opt.value === "true")?.selected,
      ).toBe(true);

      const searchGroup = catalog.filters.find((g) => g.key === "search");
      expect(searchGroup?.selectionMode).toBe("text");
      expect(searchGroup?.textValue).toBe("coffee");

      expect(catalog.summary).toContain("1 categories");
      expect(catalog.summary).toContain("1 payers");
      expect(catalog.summary).toContain("locked only");
      expect(catalog.summary).toContain('search "coffee"');
    });

    it("disables unselected groupBy options once max 3 are selected and disables metrics when itemized", () => {
      const itemizedCatalog = buildDeterministicOptionCatalog(makeBaseSpec());
      const itemizedMetrics = itemizedCatalog.behaviors.find(
        (g) => g.key === "metrics",
      );
      expect(itemizedMetrics?.maxSelections).toBe(4);
      expect(itemizedMetrics?.options.every((opt) => opt.disabled)).toBe(true);

      const maxGroupedCatalog = buildDeterministicOptionCatalog(
        makeBaseSpec({
          groupBy: [
            REPORT_GROUP_BY.CATEGORY,
            REPORT_GROUP_BY.PAID_BY,
            REPORT_GROUP_BY.CYCLE_SLUG,
          ],
          metrics: [REPORT_METRIC.SUM_AMOUNT],
        }),
      );
      const groupByGroup = maxGroupedCatalog.behaviors.find(
        (g) => g.key === "groupBy",
      );
      expect(groupByGroup?.maxSelections).toBe(3);
      expect(
        groupByGroup?.options.find(
          (opt) => opt.value === REPORT_GROUP_BY.CATEGORY,
        )?.disabled,
      ).toBeUndefined();
      expect(
        groupByGroup?.options.find(
          (opt) => opt.value === REPORT_GROUP_BY.GROUP_ID,
        )?.disabled,
      ).toBe(true);
    });
  });

  describe("applyDeterministicOptionChange", () => {
    it("applies filter updates and returns concise change summaries", () => {
      const base = makeBaseSpec();

      const catRes = applyDeterministicOptionChange(base, "categories", [
        EXPENSE_CATEGORY.GROCERIES,
        EXPENSE_CATEGORY.DINING_SOCIAL,
      ]);
      expect(catRes.spec.filters.categories).toEqual([
        EXPENSE_CATEGORY.GROCERIES,
        EXPENSE_CATEGORY.DINING_SOCIAL,
      ]);
      expect(catRes.changeSummary).toContain("Set categories filter to");

      const payerRes = applyDeterministicOptionChange(base, "paidByIds", [
        "payer-1",
      ]);
      expect(payerRes.spec.filters.paidByIds).toEqual(["payer-1"]);
      expect(payerRes.changeSummary).toBe("Filtered by 1 payer");

      const splitRes = applyDeterministicOptionChange(base, "splitMethods", [
        SPLIT_METHOD.EQUAL,
        "INVALID_METHOD",
      ]);
      expect(splitRes.spec.filters.splitMethods).toEqual([SPLIT_METHOD.EQUAL]);
      expect(splitRes.changeSummary).toContain("Set split method filter to");

      const lockRes = applyDeterministicOptionChange(base, "isLocked", "false");
      expect(lockRes.spec.filters.isLocked).toBe(false);
      expect(lockRes.changeSummary).toBe("Filtered to open expenses only");

      const searchRes = applyDeterministicOptionChange(
        base,
        "search",
        "  airline  ",
      );
      expect(searchRes.spec.filters.search).toBe("airline");
      expect(searchRes.changeSummary).toBe(
        'Set description search to "airline"',
      );

      const clearedSearch = applyDeterministicOptionChange(
        searchRes.spec,
        "search",
        "   ",
      );
      expect(clearedSearch.spec.filters.search).toBeUndefined();
      expect(clearedSearch.changeSummary).toBe("Cleared description search");
    });

    it("applies behavior updates and reconciles sort field on mode switches", () => {
      const base = makeBaseSpec();

      const twRes = applyDeterministicOptionChange(
        base,
        "timeWindow",
        REPORT_TIME_WINDOW.YEAR_TO_DATE,
      );
      expect(twRes.spec.timeWindow).toBe(REPORT_TIME_WINDOW.YEAR_TO_DATE);
      expect(twRes.changeSummary).toContain("Set time window to");

      const groupedRes = applyDeterministicOptionChange(base, "groupBy", [
        REPORT_GROUP_BY.CATEGORY,
        REPORT_GROUP_BY.PAID_BY,
      ]);
      expect(groupedRes.spec.groupBy).toEqual([
        REPORT_GROUP_BY.CATEGORY,
        REPORT_GROUP_BY.PAID_BY,
      ]);
      expect(groupedRes.spec.metrics).toEqual([REPORT_METRIC.SUM_AMOUNT]);
      expect(groupedRes.spec.sort.field).toBe(REPORT_SORT_FIELD.SUM_AMOUNT);
      expect(groupedRes.changeSummary).toContain("Grouped report by");

      const metricsRes = applyDeterministicOptionChange(
        groupedRes.spec,
        "metrics",
        [REPORT_METRIC.COUNT, REPORT_METRIC.AVG_AMOUNT],
      );
      expect(metricsRes.spec.metrics).toEqual([
        REPORT_METRIC.COUNT,
        REPORT_METRIC.AVG_AMOUNT,
      ]);
      expect(metricsRes.spec.sort.field).toBe(REPORT_SORT_FIELD.COUNT);
      expect(metricsRes.changeSummary).toContain("Set metrics to");

      const sortFieldRes = applyDeterministicOptionChange(
        metricsRes.spec,
        "sortField",
        REPORT_SORT_FIELD.AVG_AMOUNT,
      );
      expect(sortFieldRes.spec.sort.field).toBe(REPORT_SORT_FIELD.AVG_AMOUNT);
      expect(sortFieldRes.changeSummary).toBe("Sorted report by Average");

      const sortDirRes = applyDeterministicOptionChange(
        sortFieldRes.spec,
        "sortDirection",
        REPORT_SORT_DIRECTION.ASC,
      );
      expect(sortDirRes.spec.sort.direction).toBe(REPORT_SORT_DIRECTION.ASC);
      expect(sortDirRes.changeSummary).toBe("Set sort direction to Ascending");

      const itemizedRes = applyDeterministicOptionChange(
        sortDirRes.spec,
        "groupBy",
        [],
      );
      expect(itemizedRes.spec.groupBy).toEqual([]);
      expect(itemizedRes.spec.sort.field).toBe(REPORT_SORT_FIELD.EXPENSE_DATE);
      expect(itemizedRes.changeSummary).toBe(
        "Switched report to itemized expenses",
      );
    });
  });
});
