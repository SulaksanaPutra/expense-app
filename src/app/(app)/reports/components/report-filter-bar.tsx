"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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

  return (
    <Card
      variant="section"
      padding="sm"
      data-testid="report-filter-bar"
      className={cn("flex flex-nowrap items-center gap-2 overflow-x-auto", className)}
    >
      <MultiSelect
        id="report-filter-categories"
        data-testid="report-filter-categories"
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
        className="h-9 shrink-0 whitespace-nowrap text-body-sm"
        containerClassName="shrink-0"
      />

      <Select
        id="report-filter-paid-by"
        data-testid="report-filter-paid-by"
        aria-label="Filter by payer"
        variant="pill-select"
        options={payerOptions}
        value={paidById}
        onChange={onPaidByChange}
        selectedLabel={selectedPayerLabel}
        disabled={disabled}
        className="h-9 shrink-0 whitespace-nowrap text-body-sm"
        containerClassName="shrink-0"
      />

      <Select
        id="report-filter-split-method"
        data-testid="report-filter-split-method"
        aria-label="Filter by split method"
        variant="pill-select"
        options={SPLIT_METHOD_OPTIONS}
        value={splitMethod}
        onChange={onSplitMethodChange}
        selectedLabel={selectedSplitLabel}
        disabled={disabled}
        className="h-9 shrink-0 whitespace-nowrap text-body-sm"
        containerClassName="shrink-0"
      />

      <Select
        id="report-filter-locked"
        data-testid="report-filter-locked"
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
        className="h-9 shrink-0 whitespace-nowrap text-body-sm"
        containerClassName="shrink-0"
      />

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
        containerClassName="min-w-36 flex-1 shrink-0"
      />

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
