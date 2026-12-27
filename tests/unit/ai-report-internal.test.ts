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
    filterControls: [],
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
    it("handles custom date range filter request deterministically", () => {
      const result = evaluateInternalReportTurn({
        message: "Filter by custom date range from 2026-01-01 to 2026-03-31",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filters.dateFrom).toBe("2026-01-01");
      expect(result.spec?.filters.dateTo).toBe("2026-03-31");
      expect(result.spec?.filterControls).toEqual([
        {
          key: "expenseDate",
          label: "Expense Date",
          control: "DATE_RANGE",
        },
      ]);
    });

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
      expect(result.spec?.timeWindow).toBe(
        REPORT_TIME_WINDOW.TRAILING_3_CYCLES,
      );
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

    it("adds a date range filter control when user replies 'Date range' to Expense Date clarification", () => {
      const result = evaluateInternalReportTurn({
        message: "Date range",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filterControls).toEqual([
        {
          key: "expenseDate",
          label: "Expense Date",
          control: "DATE_RANGE",
        },
      ]);
    });

    it("removes a filter control and its active value when asked to remove it", () => {
      const result = evaluateInternalReportTurn({
        message: "remove expense date filter",
        currentSpec: makeBaseSpec({
          filters: { dateFrom: "2026-12-01", dateTo: "2026-12-10" },
          filterControls: [
            {
              key: "expenseDate",
              label: "Expense Date",
              control: "DATE_RANGE",
            },
          ],
        }),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filterControls).toEqual([]);
      expect(result.spec?.filters.dateFrom).toBeUndefined();
      expect(result.spec?.filters.dateTo).toBeUndefined();
    });

    it("prompts with field quickChips for starter 'Add filter' and adds chosen field", () => {
      const prompt = evaluateInternalReportTurn({
        message: "Add filter",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });

      expect(prompt.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(prompt.quickChips).toEqual([
        "Expense Date",
        "Categories",
        "Paid By",
        "Split Method",
        "Lock Status",
        "Search",
      ]);

      const dateStep = evaluateInternalReportTurn({
        message: "Expense Date",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(dateStep.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(dateStep.quickChips).toEqual(["Single date", "Date range"]);
    });

    it("handles starter 'Remove filter' when empty vs. when filters exist", () => {
      const empty = evaluateInternalReportTurn({
        message: "Remove filter",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(empty.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(empty.assistantMessage).toContain("no filters");

      const withFilter = evaluateInternalReportTurn({
        message: "Remove filter",
        currentSpec: makeBaseSpec({
          filterControls: [
            {
              key: "expenseDate",
              label: "Expense Date",
              control: "DATE_RANGE",
            },
          ],
        }),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(withFilter.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(withFilter.quickChips).toEqual(["Remove Expense Date"]);
    });

    it("handles 'Rename report', 'rename report to ...', description, and icon/color deterministically", () => {
      const askRename = evaluateInternalReportTurn({
        message: "Rename report",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(askRename.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(askRename.pendingAction).toBe("RENAME_REPORT");

      const pendingRename = evaluateInternalReportTurn({
        message: "Q4 Utilities",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: "RENAME_REPORT",
      });
      expect(pendingRename.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(pendingRename.suggestedName).toBe("Q4 Utilities");

      const renamed = evaluateInternalReportTurn({
        message: "rename report to Q4 Utilities",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(renamed.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(renamed.suggestedName).toBe("Q4 Utilities");

      const styled = evaluateInternalReportTurn({
        message: "use emerald calendar icon",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(styled.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(styled.spec?.icon).toBe("CALENDAR");
      expect(styled.spec?.iconColor).toBe("EMERALD");
    });

    it("handles 'Cycle', 'Remove column', and 'Add column' deterministically", () => {
      const cyclePrompt = evaluateInternalReportTurn({
        message: "Cycle",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(cyclePrompt.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(cyclePrompt.quickChips).toEqual([
        "Single cycle",
        "Trailing 3 cycles",
        "Trailing 6 cycles",
        "Year to date",
      ]);

      const removeColPrompt = evaluateInternalReportTurn({
        message: "Remove column",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(removeColPrompt.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(removeColPrompt.pendingAction).toBe("REMOVE_COLUMN");
      expect(removeColPrompt.quickChips).toContain("Expense Date");

      const removedCol = evaluateInternalReportTurn({
        message: "Expense Date",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: "REMOVE_COLUMN",
      });
      expect(removedCol.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(removedCol.spec?.columns).not.toContain("expenseDate");

      const addColPrompt = evaluateInternalReportTurn({
        message: "Add column",
        currentSpec: removedCol.spec!,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
      });
      expect(addColPrompt.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(addColPrompt.pendingAction).toBe("ADD_COLUMN");
      expect(addColPrompt.quickChips).toEqual(["Expense Date"]);

      const addedCol = evaluateInternalReportTurn({
        message: "Expense Date",
        currentSpec: removedCol.spec!,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        pendingAction: "ADD_COLUMN",
      });
      expect(addedCol.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(addedCol.spec?.columns).toContain("expenseDate");
    });
  });

  describe("component-scoped add/remove filter controls", () => {
    it("asks to choose Single date or Date range when 'Add filter by it' is clicked on Expense Date", () => {
      const result = evaluateInternalReportTurn({
        message: "Add filter by it",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
          "Column: Expense Date",
          "column",
          "expense_date",
        ),
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(result.assistantMessage).toContain("Single date");
      expect(result.assistantMessage).toContain("Date range");
      expect(result.quickChips).toEqual(["Single date", "Date range"]);
    });

    it("adds Split Method select control when 'Add filter by it' is clicked on Split Method column", () => {
      const result = evaluateInternalReportTurn({
        message: "Add filter by it",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
          "Column: Split Method",
          "column",
          "split_method",
        ),
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(result.spec?.filterControls).toEqual([
        {
          key: "splitMethods",
          label: "Split Method",
          control: "SPLIT_METHOD_SELECT",
        },
      ]);
    });

    it("merges text and number columns into SEARCH control when 'Add filter by it' is clicked on Description and Amount", () => {
      const first = evaluateInternalReportTurn({
        message: "Add filter by it",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
          "Column: Description",
          "column",
          "description",
        ),
      });

      expect(first.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(first.spec?.filterControls).toEqual([
        {
          key: "search",
          label: "Search",
          control: "SEARCH",
          searchFields: ["description"],
        },
      ]);

      const second = evaluateInternalReportTurn({
        message: "Add filter by it",
        currentSpec: first.spec!,
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        selectedTarget: makeTarget(
          AI_REPORT_INSPECT_TARGET_ID.TABLE_COLUMNS_SORT,
          "Column: Amount",
          "column",
          "amount_cents",
        ),
      });

      expect(second.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
      expect(second.spec?.filterControls).toEqual([
        {
          key: "search",
          label: "Search",
          control: "SEARCH",
          searchFields: ["description", "amountCents"],
        },
      ]);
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
      expect(result.spec?.timeWindow).toBe(
        REPORT_TIME_WINDOW.TRAILING_6_CYCLES,
      );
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

    it("clarifies ambiguous total-money prompts in QUICK_CHAT mode instead of mutating SUM_AMOUNT", () => {
      const result = evaluateInternalReportTurn({
        message: "how much my total money",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        mode: "QUICK_CHAT",
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage).toMatch(/what money/i);
      expect(result.quickChips).toEqual([
        "Total spend this month",
        "Spend by category",
        "Spend by payer",
      ]);
    });

    it("routes bare metric questions in QUICK_CHAT mode to NEEDS_AI instead of Updated report", () => {
      const result = evaluateInternalReportTurn({
        message: "how much?",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        mode: "QUICK_CHAT",
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.NEEDS_AI);
      expect(result.spec).toBeNull();
    });

    it("rejects natural write phrases like logging a priced dinner as UNSUPPORTED instead of filtering Dining", () => {
      const result = evaluateInternalReportTurn({
        message: "can you log a $50 dinner for me?",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        mode: "QUICK_CHAT",
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage).toMatch(/read-only/i);
    });

    it("rejects indirect write phrases like 'I just paid $25 for uber, record it please' as UNSUPPORTED", () => {
      const result = evaluateInternalReportTurn({
        message: "I just paid $25 for uber, record it please",
        currentSpec: makeBaseSpec(),
        anchorCycleSlug: ANCHOR_CYCLE,
        availablePayers: PAYERS,
        mode: "QUICK_CHAT",
      });

      expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED);
      expect(result.spec).toBeNull();
      expect(result.assistantMessage).toMatch(/read-only/i);
    });
  });
});
