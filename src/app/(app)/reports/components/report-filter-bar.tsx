"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FilterPopover } from "@/components/ui/filter-popover";
import { SearchInput } from "@/components/ui/input";
import {
  MultiSelect,
  type MultiSelectOptionProps,
} from "@/components/ui/multi-select";
import { Select, type SelectOptionProps } from "@/components/ui/select";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { cn } from "@/utils/cn";

export interface ReportFilterBarProps {
  categories: string[];
  availableCategories: string[];
  paidById: string;
  availablePayers: ReportExecutionDataResource["entities"];
  splitMethod: string;
  isLocked: boolean | null;
  searchQuery: string;
  hasActiveOverrides: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  onCategoriesChange: (categories: string[]) => void;
  onPaidByChange: (paidById: string) => void;
  onSplitMethodChange: (splitMethod: string) => void;
  onIsLockedChange: (isLocked: boolean | null) => void;
  onSearchChange: (search: string) => void;
  onReset: () => void;
}

const SPLIT_METHOD_OPTIONS: SelectOptionProps[] = [
  { value: "", label: "All Splits" },
  { value: "EQUAL", label: "Equal" },
  { value: "PERCENTAGE", label: "Percentage" },
  { value: "EXACT", label: "Exact" },
  { value: "SHARES", label: "Shares" },
];

const LOCK_STATUS_OPTIONS: SelectOptionProps[] = [
  { value: "", label: "All Statuses" },
  { value: "true", label: "Locked Only" },
  { value: "false", label: "Unlocked Only" },
];

export function ReportFilterBar({
  categories,
  availableCategories,
  paidById,
  availablePayers,
  splitMethod,
  isLocked,
  searchQuery,
  hasActiveOverrides,
  disabled = false,
  compact = false,
  className,
  onCategoriesChange,
  onPaidByChange,
  onSplitMethodChange,
  onIsLockedChange,
  onSearchChange,
  onReset,
}: ReportFilterBarProps) {
  const categoryOptions: MultiSelectOptionProps[] = React.useMemo(
    () =>
      availableCategories.map((cat) => ({
        value: cat,
        label: cat,
      })),
    [availableCategories],
  );

  const payerOptions: SelectOptionProps[] = React.useMemo(
    () => [
      { value: "", label: "All Payers" },
      ...availablePayers.map((payer) => ({
        value: payer.id,
        label: payer.label,
      })),
    ],
    [availablePayers],
  );

  const selectedPayerLabel = React.useMemo(() => {
    if (!paidById) return "Paid By: All";
    const found = availablePayers.find((p) => p.id === paidById);
    return `Paid By: ${found?.label ?? "Selected"}`;
  }, [availablePayers, paidById]);

  const selectedSplitLabel = React.useMemo(() => {
    if (!splitMethod) return "Split: All";
    const found = SPLIT_METHOD_OPTIONS.find((opt) => opt.value === splitMethod);
    return `Split: ${found?.label ?? splitMethod}`;
  }, [splitMethod]);

  const lockedValue =
    isLocked === true ? "true" : isLocked === false ? "false" : "";

  const activeDropdownCount =
    (categories.length > 0 ? 1 : 0) +
    (paidById ? 1 : 0) +
    (splitMethod ? 1 : 0) +
    (isLocked !== null ? 1 : 0);

  const renderFilterDropdowns = (idSuffix: string, fullWidth: boolean) => (
    <>
      <div
        data-report-inspect="report-filter-bar"
        data-report-inspect-key="categories"
        data-report-inspect-label="Filter: Categories"
        className={fullWidth ? "w-full" : "shrink-0"}
      >
        <MultiSelect
          id={`report-filter-categories${idSuffix}`}
          data-testid={`report-filter-categories${idSuffix}`}
          aria-label="Filter by categories"
          placeholder="Categories"
          options={categoryOptions}
          value={categories}
          onChange={onCategoriesChange}
          disabled={disabled}
          selectedLabel={
            categories.length > 0
              ? `Categories: ${categories.join(", ")}`
              : "Categories: All"
          }
          className={cn(
            "h-9 whitespace-nowrap text-body-sm",
            fullWidth ? "w-full" : "shrink-0",
          )}
        />
      </div>

      <div
        data-report-inspect="report-filter-bar"
        data-report-inspect-key="paidByIds"
        data-report-inspect-label="Filter: Paid By"
        className={fullWidth ? "w-full" : "shrink-0"}
      >
        <Select
          id={`report-filter-paid-by${idSuffix}`}
          data-testid={`report-filter-paid-by${idSuffix}`}
          aria-label="Filter by payer"
          variant="pill-select"
          options={payerOptions}
          value={paidById}
          onChange={onPaidByChange}
          selectedLabel={selectedPayerLabel}
          disabled={disabled}
          className="h-9 whitespace-nowrap text-body-sm"
          containerClassName={fullWidth ? "w-full" : "shrink-0"}
        />
      </div>

      <div
        data-report-inspect="report-filter-bar"
        data-report-inspect-key="splitMethods"
        data-report-inspect-label="Filter: Split Method"
        className={fullWidth ? "w-full" : "shrink-0"}
      >
        <Select
          id={`report-filter-split-method${idSuffix}`}
          data-testid={`report-filter-split-method${idSuffix}`}
          aria-label="Filter by split method"
          variant="pill-select"
          options={SPLIT_METHOD_OPTIONS}
          value={splitMethod}
          onChange={onSplitMethodChange}
          selectedLabel={selectedSplitLabel}
          disabled={disabled}
          className="h-9 whitespace-nowrap text-body-sm"
          containerClassName={fullWidth ? "w-full" : "shrink-0"}
        />
      </div>

      <div
        data-report-inspect="report-filter-bar"
        data-report-inspect-key="isLocked"
        data-report-inspect-label="Filter: Lock Status"
        className={fullWidth ? "w-full" : "shrink-0"}
      >
        <Select
          id={`report-filter-locked${idSuffix}`}
          data-testid={`report-filter-locked${idSuffix}`}
          aria-label="Filter by lock status"
          variant="pill-select"
          options={LOCK_STATUS_OPTIONS}
          value={lockedValue}
          onChange={(next) => {
            if (next === "true") onIsLockedChange(true);
            else if (next === "false") onIsLockedChange(false);
            else onIsLockedChange(null);
          }}
          disabled={disabled}
          className="h-9 whitespace-nowrap text-body-sm"
          containerClassName={fullWidth ? "w-full" : "shrink-0"}
        />
      </div>
    </>
  );

  return (
    <Card
      variant="section"
      padding="sm"
      data-testid="report-filter-bar"
      className={cn("flex flex-nowrap items-center gap-2", className)}
    >
      {!compact && (
        <div className="hidden shrink-0 flex-nowrap items-center gap-2 2xl:flex">
          {renderFilterDropdowns("", false)}
        </div>
      )}

      <div
        data-report-inspect="report-filter-bar"
        data-report-inspect-key="search"
        data-report-inspect-label="Filter: Search"
        className="min-w-0 flex-1"
      >
        <SearchInput
          id="report-filter-description"
          data-testid="report-filter-description"
          aria-label="Filter description"
          placeholder="Filter description..."
          size="sm"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          onClear={() => onSearchChange("")}
          disabled={disabled}
          containerClassName="min-w-0 w-full"
        />
      </div>

      <FilterPopover
        id="report-more-filters-btn"
        testId="report-more-filters-btn"
        label="Filters"
        activeCount={activeDropdownCount}
        disabled={disabled}
        align="right"
        className={compact ? undefined : "2xl:hidden"}
      >
        {renderFilterDropdowns("-popover", true)}
      </FilterPopover>

      <Button
        id="report-filter-reset"
        data-testid="report-filter-reset"
        type="button"
        variant="ghost"
        size="sm"
        leftIcon={<RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />}
        disabled={disabled || !hasActiveOverrides}
        onClick={onReset}
        className="shrink-0 whitespace-nowrap"
      >
        Reset
      </Button>
    </Card>
  );
}
