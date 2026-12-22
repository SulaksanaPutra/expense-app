import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportSpecRequest } from "@/dto/report-templates";
import {
  AI_REPORT_INTERNAL_OUTCOME,
  AI_REPORT_PENDING_ACTION,
} from "@/utils/ai-report-ui-types";
import {
  REPORT_DATASET,
  REPORT_FILTER_CONTROL,
  REPORT_SORT_DIRECTION,
  REPORT_SORT_FIELD,
  REPORT_TIME_WINDOW,
} from "@/types";

const mockGenerateContent = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class MockGoogleGenAI {
    models = {
      generateContent: mockGenerateContent,
    };
  },
  Type: {
    OBJECT: "OBJECT",
    STRING: "STRING",
  },
}));

import { evaluateInternalReportTurn } from "@/app/(app)/reports/utils/ai-report-internal";
import { reconcileReportSpecBehavior } from "@/app/(app)/reports/utils/ai-report-deterministic-catalog";
import { deriveReportColumns } from "@/lib/transform/report-dataset-registry";
import { generateSampleReportPreview } from "@/lib/transform/report-sample-preview";
import { aiReportsService } from "@/services/ai-reports.service";

const ANCHOR_CYCLE = "2026-12";
const PAYERS = [{ id: "payer-alex-1", label: "Alex Rivera" }];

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

describe("ai-report mock scenarios", () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.GEMINI_API_KEY = "test-gemini-key";
    delete process.env.GEMINI_MODEL;
    delete process.env.GEMINI_MODELS;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    vi.restoreAllMocks();
  });

  it('a. routes meta/conversational question "what column we have, i mean column i can add?" to NEEDS_AI without setting AVG_AMOUNT', () => {
    const result = evaluateInternalReportTurn({
      message: "what column we have, i mean column i can add?",
      currentSpec: makeBaseSpec({ metrics: [] }),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });

    expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.NEEDS_AI);
    expect(result.spec).toBeNull();

    const greeting = evaluateInternalReportTurn({
      message: "hello? how are you",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(greeting.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.NEEDS_AI);
    expect(greeting.spec).toBeNull();

    const whichCols = evaluateInternalReportTurn({
      message: "which columns can I add?",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(whichCols.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.NEEDS_AI);
    expect(whichCols.spec).toBeNull();
  });

  it('b. matches "add filter expense date" to expense date filter clarification and allows start/end date phrasing', () => {
    const result = evaluateInternalReportTurn({
      message: "add filter expense date",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });

    expect(result.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
    expect(result.quickChips).toEqual(["Single date", "Date range"]);

    const rangeResult = evaluateInternalReportTurn({
      message: "add filter expense date range",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(rangeResult.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(rangeResult.spec?.filterControls).toEqual([
      {
        key: "expenseDate",
        label: "Expense Date",
        control: REPORT_FILTER_CONTROL.DATE_RANGE,
      },
    ]);

    const startDatePrompt = evaluateInternalReportTurn({
      message: "add filter for start date and end date",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(startDatePrompt.outcome).not.toBe(
      AI_REPORT_INTERNAL_OUTCOME.UNSUPPORTED,
    );
  });

  it("c. canonicalizes Gemini columns ['paidBy', 'expenseDate', 'amountCents'] to include 'paidById' so deriveReportColumns() keeps it", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Updated columns to show payer, date, and amount.",
        suggestedName: "Itemized Spend",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: [],
          metrics: [],
          columns: [
            "paidBy",
            "expenseDate",
            "amountCents",
            "invalidHallucinated",
          ],
          filters: {},
          filterControls: [],
          sort: { field: "expense_date", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Show paid by, date, and amount" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("READY");
    expect(result.spec?.columns).toEqual([
      "paidById",
      "expenseDate",
      "amountCents",
    ]);

    const derived = deriveReportColumns(result.spec!);
    expect(derived.map((c) => c.key)).toEqual([
      "paidById",
      "expenseDate",
      "amountCents",
    ]);

    const callConfig = mockGenerateContent.mock.calls[0]?.[0] as {
      config?: { systemInstruction?: string };
    };
    expect(callConfig.config?.systemInstruction).toContain("allowedColumns");
    expect(callConfig.config?.systemInstruction).toContain("paidById");
  });

  it("d. preserves filterControls entry with alias key 'date' and missing label by defaulting label from registry", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "Added the Expense Date range filter.",
        suggestedName: "Date Filtered Report",
        suggestedDescription: null,
        spec: {
          schemaVersion: 1,
          dataset: "EXPENSE_REPORTS",
          timeWindow: "SINGLE_CYCLE",
          groupBy: [],
          metrics: [],
          filters: {},
          filterControls: [
            { key: "date", control: "DATE_RANGE" },
            { key: "categories", control: "CATEGORY_MULTI_SELECT" },
          ],
          sort: { field: "expense_date", direction: "DESC" },
        },
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Add date range filter" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("READY");
    expect(result.spec?.filterControls).toEqual([
      {
        key: "expenseDate",
        label: "Expense Date",
        control: REPORT_FILTER_CONTROL.DATE_RANGE,
      },
      {
        key: "categories",
        label: "Categories",
        control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
      },
    ]);
  });

  it("d2. guards assistantMessage when spec is null so it never claims a column/filter was added (including RPT-18)", async () => {
    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "CLARIFY",
        assistantMessage: "Added the Expense Date filter to your report.",
        suggestedName: null,
        suggestedDescription: null,
        spec: null,
        scopeOverride: null,
      }),
    });

    const result = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Add expense date filter" }],
      resolveEntities: vi.fn(),
    });

    expect(result.status).toBe("CLARIFY");
    expect(result.spec).toBeNull();
    expect(result.assistantMessage).not.toMatch(/\badded\b/i);

    mockGenerateContent.mockResolvedValueOnce({
      text: JSON.stringify({
        status: "CLARIFY",
        assistantMessage: "I added paidBy",
        suggestedName: null,
        suggestedDescription: null,
        spec: null,
        scopeOverride: null,
      }),
    });

    const rpt18 = await aiReportsService.interpretBuilderPrompt({
      messages: [{ role: "user", content: "Add paidBy" }],
      resolveEntities: vi.fn(),
    });

    expect(rpt18.status).toBe("CLARIFY");
    expect(rpt18.spec).toBeNull();
    expect(rpt18.assistantMessage).not.toMatch(/\badded\b/i);
  });

  it("e. reconcileReportSpecBehavior() preserves and generateSampleReportPreview() applies date, dateFrom, and dateTo filters", () => {
    const specWithRange = makeBaseSpec({
      timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
      filters: {
        dateFrom: "2026-12-05",
        dateTo: "2026-12-15",
      },
    });

    const reconciledRange = reconcileReportSpecBehavior(specWithRange);
    expect(reconciledRange.filters.dateFrom).toBe("2026-12-05");
    expect(reconciledRange.filters.dateTo).toBe("2026-12-15");

    const rangePreview = generateSampleReportPreview(
      reconciledRange,
      ANCHOR_CYCLE,
    );
    expect(rangePreview.rows.length).toBeGreaterThan(0);
    for (const row of rangePreview.rows) {
      expect(row.expenseDate! >= "2026-12-05").toBe(true);
      expect(row.expenseDate! <= "2026-12-15").toBe(true);
    }

    const specWithExactDate = makeBaseSpec({
      timeWindow: REPORT_TIME_WINDOW.SINGLE_CYCLE,
      filters: {
        date: "2026-12-04",
      },
    });
    const reconciledExact = reconcileReportSpecBehavior(specWithExactDate);
    expect(reconciledExact.filters.date).toBe("2026-12-04");

    const exactPreview = generateSampleReportPreview(
      reconciledExact,
      ANCHOR_CYCLE,
    );
    expect(exactPreview.rows.length).toBeGreaterThan(0);
    for (const row of exactPreview.rows) {
      expect(row.expenseDate).toBe("2026-12-04");
    }
  });

  it("RPT-21: returns CLARIFY instead of NEEDS_AI on empty or whitespace input", () => {
    const empty = evaluateInternalReportTurn({
      message: "   ",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });

    expect(empty.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.CLARIFY);
    expect(empty.spec).toBeNull();
    expect(empty.assistantMessage.length).toBeGreaterThan(0);
  });

  it("RPT-09 & RPT-10: extracts YYYY-MM-DD date ranges locally without UNSUPPORTED rejection", () => {
    const between = evaluateInternalReportTurn({
      message: "expenses between 2026-12-01 and 2026-12-15",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(between.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(between.spec?.filters.dateFrom).toBe("2026-12-01");
    expect(between.spec?.filters.dateTo).toBe("2026-12-15");
    expect(between.spec?.filterControls).toContainEqual({
      key: "expenseDate",
      label: "Expense Date",
      control: REPORT_FILTER_CONTROL.DATE_RANGE,
    });

    const startEnd = evaluateInternalReportTurn({
      message: "start date 2026-12-05 end date 2026-12-20",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(startEnd.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(startEnd.spec?.filters.dateFrom).toBe("2026-12-05");
    expect(startEnd.spec?.filters.dateTo).toBe("2026-12-20");
  });

  it("RPT-02 & RPT-01: does not delete splitMethods filter without 'filter' keyword and supports single-turn column add/remove", () => {
    const specWithSplitFilter = makeBaseSpec({
      filterControls: [
        {
          key: "splitMethods",
          label: "Split Method",
          control: REPORT_FILTER_CONTROL.SPLIT_METHOD_SELECT,
        },
      ],
    });

    const withoutKeyword = evaluateInternalReportTurn({
      message: "remove split method",
      currentSpec: specWithSplitFilter,
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(withoutKeyword.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(withoutKeyword.spec?.filterControls).toHaveLength(0);

    const withKeyword = evaluateInternalReportTurn({
      message: "remove split method filter",
      currentSpec: specWithSplitFilter,
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(withKeyword.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(withKeyword.spec?.filterControls).toHaveLength(0);

    const pendingRemove = evaluateInternalReportTurn({
      message: "Remove Split Method",
      currentSpec: specWithSplitFilter,
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
      pendingAction: AI_REPORT_PENDING_ACTION.REMOVE_FILTER,
    });
    expect(pendingRemove.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(pendingRemove.spec?.filterControls).toHaveLength(0);

    const removeCol = evaluateInternalReportTurn({
      message: "remove column split method",
      currentSpec: specWithSplitFilter,
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(removeCol.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(removeCol.spec?.columns).not.toContain("splitMethod");
    expect(removeCol.spec?.filterControls).toHaveLength(1);

    const addCol = evaluateInternalReportTurn({
      message: "add column paidBy",
      currentSpec: makeBaseSpec({ columns: ["expenseDate", "amountCents"] }),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(addCol.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(addCol.spec?.columns).toContain("paidById");
  });

  it("RPT-40: extracts compound group by dimensions including category and payer", () => {
    const andPayer = evaluateInternalReportTurn({
      message: "group by category and payer",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(andPayer.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(andPayer.spec?.groupBy).toEqual(["category", "paid_by"]);

    const commaPaidBy = evaluateInternalReportTurn({
      message: "group by category, paid by",
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(commaPaidBy.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(commaPaidBy.spec?.groupBy).toEqual(["category", "paid_by"]);
  });

  it("RPT-38: clears all active filters and filterControls on 'remove all filters' / 'clear all filters'", () => {
    const specWithFilters = makeBaseSpec({
      filters: {
        categories: ["Dining & Social"],
        splitMethods: ["EQUAL"],
        isLocked: true,
      },
      filterControls: [
        {
          key: "categories",
          label: "Categories",
          control: REPORT_FILTER_CONTROL.CATEGORY_MULTI_SELECT,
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
      ],
    });

    const removedAll = evaluateInternalReportTurn({
      message: "remove all filters",
      currentSpec: specWithFilters,
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(removedAll.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(removedAll.spec?.filterControls).toEqual([]);
    expect(removedAll.spec?.filters.categories).toBeUndefined();
    expect(removedAll.spec?.filters.splitMethods).toBeUndefined();
    expect(removedAll.spec?.filters.isLocked).toBeUndefined();

    const clearedAll = evaluateInternalReportTurn({
      message: "clear all filters",
      currentSpec: specWithFilters,
      anchorCycleSlug: ANCHOR_CYCLE,
      availablePayers: PAYERS,
    });
    expect(clearedAll.outcome).toBe(AI_REPORT_INTERNAL_OUTCOME.HANDLED);
    expect(clearedAll.spec?.filterControls).toEqual([]);
  });

  it("preserves non-null fallbackReason during active cooldown for locally-handled INTERNAL turns", async () => {
    const {
      REPORT_FALLBACK_REASON,
      REPORT_RESPONSE_SOURCE,
      sendReportBuilderMessage,
    } = await import("@/app/(app)/reports/utils/ai-report-client");

    const nowMs = 1_700_000_000_000;
    const result = await sendReportBuilderMessage({
      messages: [{ role: "user", content: "filter dining" }],
      currentSpec: makeBaseSpec(),
      anchorCycleSlug: ANCHOR_CYCLE,
      now: () => nowMs,
      cooldownState: {
        untilMs: nowMs + 60_000,
        reason: REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      },
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.responseSource).toBe(REPORT_RESPONSE_SOURCE.INTERNAL);
      expect(result.fallbackReason).toBe(
        REPORT_FALLBACK_REASON.UPSTREAM_UNAVAILABLE,
      );
    }
  });
});
