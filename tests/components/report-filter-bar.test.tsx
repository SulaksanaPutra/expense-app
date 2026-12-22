// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReportFilterBar } from "@/app/(app)/reports/components/report-filter-bar";

describe("ReportFilterBar (schema-driven controls)", () => {
  afterEach(() => {
    cleanup();
  });
  const baseProps = {
    categories: [],
    availableCategories: ["Food", "Travel"],
    paidById: "",
    availablePayers: [],
    splitMethod: "",
    isLocked: null,
    searchQuery: "",
    hasActiveOverrides: false,
    onCategoriesChange: vi.fn(),
    onPaidByChange: vi.fn(),
    onSplitMethodChange: vi.fn(),
    onIsLockedChange: vi.fn(),
    onSearchChange: vi.fn(),
    onReset: vi.fn(),
  };

  it("renders nothing when controls is empty", () => {
    const { container } = render(
      <ReportFilterBar {...baseProps} controls={[]} />,
    );
    expect(container.firstChild).toBeNull();
  });

  it("renders single DATE input and dynamic SEARCH placeholder from searchFields", () => {
    render(
      <ReportFilterBar
        {...baseProps}
        controls={[
          { key: "expenseDate", label: "Expense Date", control: "DATE" },
          {
            key: "search",
            label: "Search",
            control: "SEARCH",
            searchFields: ["description", "amountCents"],
          },
        ]}
      />,
    );

    expect(screen.getByTestId("report-filter-date")).toBeTruthy();
    expect(screen.queryByTestId("report-filter-date-from")).toBeNull();
    expect(
      screen.getByPlaceholderText("Search by Description, Amount..."),
    ).toBeTruthy();
  });

  it("renders DATE_RANGE inputs without rendering unconfigured enum dropdowns", () => {
    render(
      <ReportFilterBar
        {...baseProps}
        controls={[
          { key: "expenseDate", label: "Expense Date", control: "DATE_RANGE" },
        ]}
      />,
    );

    expect(screen.getByTestId("report-filter-date-from")).toBeTruthy();
    expect(screen.getByTestId("report-filter-date-to")).toBeTruthy();
    expect(screen.queryByTestId("report-filter-categories")).toBeNull();
    expect(screen.queryByTestId("report-filter-description")).toBeNull();
  });
});
