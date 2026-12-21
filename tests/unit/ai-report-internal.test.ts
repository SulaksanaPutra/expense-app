import { describe, expect, it } from "vitest";
import type { ReportSpecRequest } from "@/dto/report-templates";
import {
  AI_REPORT_CLIENT_MESSAGES,
  AI_REPORT_INSPECT_TARGET_ID,
  AI_REPORT_INTERNAL_OUTCOME,
  type AiReportInspectedTarget,
} from "@/utils/ai-report-ui-types";
import {
  EXPENSE_CATEGORY,
  REPORT_DATASET,
  REPORT_GROUP_BY,
  REPORT_METRIC,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
  SPLIT_METHOD,
} from "@/types";
import {
  evaluateInternalReportTurn,
  makeInternalUnrecognizedReply,
} from "@/app/(app)/reports/utils/ai-report-internal";

const ANCHOR_CYCLE = "2026-12";

const PAYERS = [
  { id: "payer-alex-1", label: "Alex Rivera" },
  { id: "payer-alex-2", label: "Alex Kim" },
  { id: "payer-sam", label: "Sam Chen" },
];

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
    sort: {
      field: REPORT_SORT_FIELD.EXPENSE_DATE,
      direction: REPORT_SORT_DIRECTION.DESC,
    },
    ...overrides,
  };
}

function makeTarget(
  id: AiReportInspectedTarget["id"],
  label: string,
  kind: AiReportInspectedTarget["kind"],
  targetKey?: string,
): AiReportInspectedTarget {
  return {
    id,
    label,
    kind,
    ...(targetKey ? { targetKey } : {}),
  };
}

describe("ai-report-internal", () => {
  describe("unsupported requests", () => {
    it.each([
      "Show me net balances for everyone",
      "Include all settlements from this month",
      "Filter by custom date range from 2026-01-01 to 2026-03-31",
      "Show expenses with amount range over $100",
    ])("marks unsupported request as UNSUPPORTED: %s", (message) => {
      const result = evaluateInternalReportTurn({
        message,
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage.length).toBeGreaterThan(0);
      expect(result.optionCatalog.filters.length).toBeGreaterThan(0);
      expect(result.optionCatalog.behaviors.length).toBeGreaterThan(0);
    });
  });

  describe("generic report creation", () => {
    it('handles "create a report" locally with full deterministic optionCatalog', () => {
      const result = evaluateInternalReportTurn({
        message: "create a report",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec).not.toBeNull();
      expect(result.optionCatalog.filters.map((g) => g.key)).toEqual([
        "categories",
        "paidByIds",
        "splitMethods",
        "isLocked",
        "search",
      ]);
      expect(result.optionCatalog.behaviors.map((g) => g.key)).toEqual([
        "timeWindow",
        "groupBy",
        "metrics",
        "sortField",
        "sortDirection",
      ]);
    });
  });

  describe("deterministic filter and behavior extraction", () => {
    it("extracts time window, categories + aliases, split methods, lock status, search, grouping, metrics, and sort", () => {
      const result = evaluateInternalReportTurn({
        message:
          'Show locked coffee and supermarket expenses split equally over the last 3 months containing "roast" grouped by category with average and count sorted by count ascending',
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec).not.toBeNull();
      expect(result.spec?.timeWindow).toBe(REPORT_TIME_WINDOW.TRAILING_3_CYCLES);
      expect(result.spec?.filters.categories).toEqual(
        expect.arrayContaining([
          EXPENSE_CATEGORY.GROCERIES,
          EXPENSE_CATEGORY.DINING_SOCIAL,
        ]),
      );
      expect(result.spec?.filters.splitMethods).toEqual([SPLIT_METHOD.EQUAL]);
      expect(result.spec?.filters.isLocked).toBe(true);
      expect(result.spec?.filters.search).toBe("roast");
      expect(result.spec?.groupBy).toEqual([REPORT_GROUP_BY.CATEGORY]);
      expect(result.spec?.metrics).toEqual(
        expect.arrayContaining([REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.COUNT]),
      );
      expect(result.spec?.sort).toEqual({
        field: REPORT_SORT_FIELD.COUNT,
        direction: REPORT_SORT_DIRECTION.ASC,
      });
      expect(result.changeSummary).toBeTruthy();
    });

    it("matches a unique payer deterministically", () => {
      const result = evaluateInternalReportTurn({
        message: "Show expenses paid by Sam",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filters.paidByIds).toEqual(["payer-sam"]);
      expect(result.clarificationCandidates).toEqual([]);
    });

    it("returns CLARIFY with candidates when payer name is ambiguous", () => {
      const result = evaluateInternalReportTurn({
        message: "Show expenses paid by Alex",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(result.spec).toBeNull();
      expect(result.clarificationCandidates.map((c) => c.id)).toEqual([
        "payer-alex-1",
        "payer-alex-2",
      ]);
      expect(result.assistantMessage).toContain("Alex Rivera");
      expect(result.assistantMessage).toContain("Alex Kim");
    });

    it("clears all filters when user asks to reset filters", () => {
      const result = evaluateInternalReportTurn({
        message: "reset all filters",
        currentSpec: makeBaseSpec({
          filters: {
            categories: [EXPENSE_CATEGORY.GROCERIES],
            isLocked: true,
            search: "milk",
          },
        }),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filters).toEqual({});
      expect(result.changeSummary).toBe("Cleared all filters");
    });
  });

  describe("component-scoped edits with selectedTarget", () => {
    it("updates time window when scoped to report-time-window", () => {
      const result = evaluateInternalReportTurn({
        message: "last 6 months",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.TIME_WINDOW,
          "Time Window",
          "filter",
        ),
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.timeWindow).toBe(REPORT_TIME_WINDOW.TRAILING_6_CYCLES);
    });

    it("updates filters when scoped to report-filter-bar", () => {
      const result = evaluateInternalReportTurn({
        message: "unlocked rent expenses",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.FILTER_BAR,
          "Report Filter Bar",
          "filter",
        ),
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filters.isLocked).toBe(false);
      expect(result.spec?.filters.categories).toEqual([
        EXPENSE_CATEGORY.HOUSING_UTILITIES,
      ]);
    });

    it("updates grouping and metrics when scoped to report-grouping-metrics", () => {
      const result = evaluateInternalReportTurn({
        message: "group by cycle with average and count",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.GROUPING_METRICS,
          "Grouping & Metrics",
          "control",
        ),
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.groupBy).toEqual([REPORT_GROUP_BY.CYCLE_SLUG]);
      expect(result.spec?.metrics).toEqual(
        expect.arrayContaining([REPORT_METRIC.AVG_AMOUNT, REPORT_METRIC.COUNT]),
      );
    });

    it("updates sort column and direction when scoped to report-table-columns-sort", () => {
      const result = evaluateInternalReportTurn({
        message: "lowest",
        currentSpec: makeBaseSpec({
          groupBy: [],
          sort: {
            field: REPORT_SORT_FIELD.EXPENSE_DATE,
            direction: REPORT_SORT_DIRECTION.DESC,
          },
        }),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
          "Table Columns & Sort",
          "column",
          REPORT_SORT_FIELD.AMOUNT_CENTS,
        ),
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.sort).toEqual({
        field: REPORT_SORT_FIELD.AMOUNT_CENTS,
        direction: REPORT_SORT_DIRECTION.ASC,
      });
    });
  });

  describe("open-ended interpretive prompts and unrecognized reply", () => {
    it("routes open-ended analytical prompt to NEEDS_AI", () => {
      const result = evaluateInternalReportTurn({
        message: "why did spending spike and suggest where to cut back",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.NEEDS_AI);
      expect(result.spec).toBeNull();
    });

    it("builds offline unrecognized reply with deterministic optionCatalog", () => {
      const reply = makeInternalUnrecognizedReply(makeBaseSpec(), PAYERS);
      expect(reply.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED);
      expect(reply.assistantMessage).toBe(
        AI_REPORT_CLIENT_MESSAGES.OFFLINE_UNRECOGNIZED_MESSAGE,
      );
      expect(reply.optionCatalog.filters.length).toBeGreaterThan(0);
      expect(reply.optionCatalog.behaviors.length).toBeGreaterThan(0);
    });
  });
});
