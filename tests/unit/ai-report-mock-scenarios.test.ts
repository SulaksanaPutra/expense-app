import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReportSpecRequest } from "@/dto/report-templates";
import { AI_REPORT_INTERNAL_OUTCOME } from "@/utils/ai-report-ui-types";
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
          columns: ["paidBy", "expenseDate", "amountCents", "invalidHallucinated"],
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

  it("d2. guards assistantMessage when spec is null so it never claims a column/filter was added", async () => {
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
});
