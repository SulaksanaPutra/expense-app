// @vitest-environment jsdom
import * as React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportDataTable } from "@/app/(app)/reports/components/report-data-table";
import { QuickReportAnswerCard } from "@/app/(app)/reports/components/quick-report-answer-card";
import type { AiQuickChatDataResource } from "@/dto/ai-reports";
import type { ReportExecutionDataResource } from "@/dto/reports";

const SAMPLE_COLUMNS: ReportExecutionDataResource["columns"] = [
  {
    key: "category",
    label: "Category",
    type: "BADGE",
    sortable: true,
  },
  {
    key: "sumAmountCents",
    label: "Total Amount",
    type: "MONEY",
    currencyKey: "currency",
    align: "RIGHT",
    sortable: true,
  },
];

const EMPTY_QUICK_DATA: AiQuickChatDataResource = {
  status: "READY",
  assistantMessage: "No matching rows for this cycle.",
  suggestedName: "Empty Report",
  suggestedDescription: null,
  spec: null,
  scopeOverride: null,
  resolvedEntities: [],
  clarificationCandidates: [],
  columns: SAMPLE_COLUMNS,
  rows: [],
  filters: [],
  entities: [],
};

afterEach(() => {
  cleanup();
});

describe("ReportDataTable empty states", () => {
  it("distinguishes unfiltered empty state from filtered empty state and matches aria-label to title", () => {
    const onReset = vi.fn();
    const { rerender } = render(
      <ReportDataTable
        columns={SAMPLE_COLUMNS}
        rows={[]}
        entities={[]}
        sortField="SUM_AMOUNT"
        sortDirection="DESC"
        onSortChange={vi.fn()}
        currentPage={1}
        totalPages={1}
        totalCount={0}
        pageSize={25}
        onPageChange={vi.fn()}
        hasActiveFilters={false}
        onResetFilters={onReset}
      />,
    );

    const unfilteredRow = document.getElementById("report-data-table-empty");
    expect(unfilteredRow).toHaveAttribute("aria-label", "No report rows");
    expect(screen.getByText("No report rows")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear all filters" }),
    ).not.toBeInTheDocument();

    rerender(
      <ReportDataTable
        columns={SAMPLE_COLUMNS}
        rows={[]}
        entities={[]}
        sortField="SUM_AMOUNT"
        sortDirection="DESC"
        onSortChange={vi.fn()}
        currentPage={1}
        totalPages={1}
        totalCount={0}
        pageSize={25}
        onPageChange={vi.fn()}
        hasActiveFilters
        onResetFilters={onReset}
      />,
    );

    const filteredRow = document.getElementById("report-data-table-empty");
    expect(filteredRow).toHaveAttribute(
      "aria-label",
      "No matching report rows",
    );
    expect(
      screen.getByText(
        "Try adjusting your inline filters or clearing them to see more results.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear all filters" }),
    ).not.toBeInTheDocument();
  });

  it("uses custom emptyTitle for aria-label instead of a hardcoded label", () => {
    render(
      <ReportDataTable
        columns={SAMPLE_COLUMNS}
        rows={[]}
        entities={[]}
        sortField="SUM_AMOUNT"
        sortDirection="DESC"
        onSortChange={vi.fn()}
        currentPage={1}
        totalPages={1}
        totalCount={0}
        pageSize={25}
        onPageChange={vi.fn()}
        emptyTitle="No preview rows yet"
        emptyDescription="Send a prompt on the right."
      />,
    );

    const emptyRow = document.getElementById("report-data-table-empty");
    expect(emptyRow).toHaveAttribute("aria-label", "No preview rows yet");
    expect(screen.getByText("No preview rows yet")).toBeInTheDocument();
  });

  it("suppresses redundant TableEmpty when hasError is true with no rows", () => {
    const { container } = render(
      <ReportDataTable
        columns={SAMPLE_COLUMNS}
        rows={[]}
        entities={[]}
        sortField="SUM_AMOUNT"
        sortDirection="DESC"
        onSortChange={vi.fn()}
        currentPage={1}
        totalPages={1}
        totalCount={0}
        pageSize={25}
        onPageChange={vi.fn()}
        hasError
      />,
    );

    expect(container.firstChild).toBeNull();
    expect(screen.queryByTestId("report-data-table")).not.toBeInTheDocument();
  });

  it("omits empty thead when columns.length is 0", () => {
    render(
      <ReportDataTable
        columns={[]}
        rows={[]}
        entities={[]}
        sortField="SUM_AMOUNT"
        sortDirection="DESC"
        onSortChange={vi.fn()}
        currentPage={1}
        totalPages={1}
        totalCount={0}
        pageSize={25}
        onPageChange={vi.fn()}
      />,
    );

    const table = screen.getByTestId("report-data-table");
    expect(table.querySelector("thead")).toBeNull();
    expect(screen.getByText("No report rows")).toBeInTheDocument();
  });
});

describe("QuickReportAnswerCard empty and loading states", () => {
  it("renders reachable TableEmpty without double border wrapper when columns exist and rows are empty", () => {
    render(
      <QuickReportAnswerCard
        turnId="turn-empty"
        data={EMPTY_QUICK_DATA}
        onSelectCandidate={vi.fn()}
        onSaveTemplate={vi.fn()}
        onOpenInBuilder={vi.fn()}
      />,
    );

    const table = document.getElementById("quick-chat-table-turn-empty");
    expect(table).not.toBeNull();
    expect(table?.parentElement?.className).not.toContain("border");
    expect(screen.getByText("No matching rows")).toBeInTheDocument();
  });

  it("renders reachable TableLoading when isLoading is true and columns exist", () => {
    render(
      <QuickReportAnswerCard
        turnId="turn-loading"
        isLoading
        data={EMPTY_QUICK_DATA}
        onSelectCandidate={vi.fn()}
        onSaveTemplate={vi.fn()}
        onOpenInBuilder={vi.fn()}
      />,
    );

    expect(
      screen.getByText("Loading quick report results..."),
    ).toBeInTheDocument();
  });
});
