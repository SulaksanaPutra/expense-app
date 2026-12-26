// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReportFilterBar } from "@/app/(app)/reports/components/report-filter-bar";
import { evaluateInternalReportTurn } from "@/app/(app)/reports/utils/ai-report-internal";
import type { ReportSpecRequest } from "@/dto/report-templates";
import { AI_CHAT_MODE, AI_CHAT_STATUS } from "@/types";

const mockGenerateContent = vi.fn();

vi.mock("@google/genai", () => ({
  GoogleGenAI: class {
    models = { generateContent: mockGenerateContent };
  },
  Type: { OBJECT: "OBJECT", STRING: "STRING" },
}));

import { interpretReportPrompt } from "@/lib/api/ai-reports-interpreter";

const BASE_SPEC: ReportSpecRequest = {
  schemaVersion: 1,
  dataset: "EXPENSE_REPORTS",
  timeWindow: "SINGLE_CYCLE",
  groupBy: [],
  metrics: [],
  columns: ["paidById", "expenseDate", "description", "splitMethod", "amountCents"],
  filters: {},
  filterControls: [],
  sort: { field: "expense_date", direction: "DESC" },
};

beforeEach(() => {
  process.env.GEMINI_API_KEY = "test-key";
  mockGenerateContent.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("ai-report full-pipeline interpreter contract (user words -> Gemini spec -> rendered ReportFilterBar)", () => {
  it("normalizes lowercase Gemini filterControls ('date') and renders the Expense Date input in ReportFilterBar", async () => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "I've added the Expense Date filter to your report.",
        spec: {
          ...BASE_SPEC,
          filterControls: [{ key: "date", control: "date", label: "Expense Date" }],
        },
      }),
    });

    const result = await interpretReportPrompt({
      mode: AI_CHAT_MODE.QUICK_CHAT,
      messages: [{ role: "user", content: "add filter date please" }],
      currentSpec: BASE_SPEC,
      resolveEntities: async () => [],
    });

    expect(result.status).toBe(AI_CHAT_STATUS.READY);
    expect(result.spec?.filterControls).toEqual([
      { key: "expenseDate", label: "Expense Date", control: "DATE" },
    ]);

    render(
      <ReportFilterBar
        controls={result.spec?.filterControls ?? []}
        categories={[]}
        availableCategories={[]}
        paidById=""
        availablePayers={[]}
        splitMethod=""
        isLocked={null}
        searchQuery=""
        hasActiveOverrides={false}
        onCategoriesChange={vi.fn()}
        onPaidByChange={vi.fn()}
        onSplitMethodChange={vi.fn()}
        onIsLockedChange={vi.fn()}
        onSearchChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );

    expect(screen.getByTestId("report-filter-date")).toBeTruthy();
  });

  it("reconciles missing filterControls when Gemini claims 'I've added the Expense Date filter' and renders date-range inputs", async () => {
    mockGenerateContent.mockResolvedValue({
      text: JSON.stringify({
        status: "READY",
        assistantMessage: "I've added the Expense Date filter to your report.",
        spec: {
          ...BASE_SPEC,
          filterControls: [],
        },
      }),
    });

    const result = await interpretReportPrompt({
      mode: AI_CHAT_MODE.QUICK_CHAT,
      messages: [{ role: "user", content: "add filter date please" }],
      currentSpec: BASE_SPEC,
      resolveEntities: async () => [],
    });

    expect(result.status).toBe(AI_CHAT_STATUS.READY);
    expect(result.spec?.filterControls).toEqual([
      { key: "expenseDate", label: "Expense Date", control: "DATE_RANGE" },
    ]);

    render(
      <ReportFilterBar
        controls={result.spec?.filterControls ?? []}
        categories={[]}
        availableCategories={[]}
        paidById=""
        availablePayers={[]}
        splitMethod=""
        isLocked={null}
        searchQuery=""
        hasActiveOverrides={false}
        onCategoriesChange={vi.fn()}
        onPaidByChange={vi.fn()}
        onSplitMethodChange={vi.fn()}
        onIsLockedChange={vi.fn()}
        onSearchChange={vi.fn()}
        onReset={vi.fn()}
      />,
    );

    expect(screen.getByTestId("report-filter-date-from")).toBeTruthy();
    expect(screen.getByTestId("report-filter-date-to")).toBeTruthy();
  });

  it("handles offline greeting 'hello?' gracefully in ai-report-internal", () => {
    const turn = evaluateInternalReportTurn({
      message: "hello?",
      currentSpec: BASE_SPEC,
      anchorCycleSlug: "2026-12",
      availablePayers: [],
    });

    expect(turn.assistantMessage.toLowerCase()).toContain("hi!");
    expect(turn.quickChips).toContain("Add filter");
  });
});
