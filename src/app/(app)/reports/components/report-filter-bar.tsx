"use client";

import * as React from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DateInput } from "@/components/ui/date-input";
import { FilterPopover } from "@/components/ui/filter-popover";
import { SearchInput } from "@/components/ui/input";
import {
  MultiSelect,
  type MultiSelectOptionProps,
} from "@/components/ui/multi-select";
import { Select, type SelectOptionProps } from "@/components/ui/select";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { ReportExecutionDataResource } from "@/dto/reports";
import { cn } from "@/utils/cn";

export interface ReportFilterBarProps {
  controls: readonly ReportSpecRequest["filterControls"][number][];
  date?: string;
  dateFrom?: string;
  dateTo?: string;
  categories: string[];
  availableCategories: string[];
  paidById: string;
  paidByIds?: string[];
  availablePayers: ReportExecutionDataResource["entities"];
  splitMethod: string;
  splitMethods?: string[];
  isLocked: boolean | null;
  searchQuery: string;
  hasActiveOverrides: boolean;
  disabled?: boolean;
  compact?: boolean;
  className?: string;
  onDateChange?: (date: string) => void;
  onDateFromChange?: (dateFrom: string) => void;
  onDateToChange?: (dateTo: string) => void;
  onCategoriesChange: (categories: string[]) => void;
  onPaidByChange: (paidById: string) => void;
  onPaidByIdsChange?: (paidByIds: string[]) => void;
  onSplitMethodChange: (splitMethod: string) => void;
  onSplitMethodsChange?: (splitMethods: string[]) => void;
  onIsLockedChange: (isLocked: boolean | null) => void;
  onSearchChange: (search: string) => void;
  onReset: () => void;
}

const SEARCH_FIELD_LABELS: Record<string, string> = {
  description: "Description",
  category: "Category",
  amountCents: "Amount",
  cycleSlug: "Cycle",
};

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
  controls,
  date = "",
  dateFrom = "",
  dateTo = "",
  categories,
  availableCategories,
  paidById,
  paidByIds,
  availablePayers,
  splitMethod,
  splitMethods,
  isLocked,
  searchQuery,
  hasActiveOverrides,
  disabled = false,
  compact = false,
  className,
  onDateChange,
  onDateFromChange,
  onDateToChange,
  onCategoriesChange,
  onPaidByChange,
  onPaidByIdsChange,
  onSplitMethodChange,
  onSplitMethodsChange,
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

  const effectivePaidByIds = React.useMemo(
    () => paidByIds ?? (paidById ? [paidById] : []),
    [paidById, paidByIds],
  );

  const effectiveSplitMethods = React.useMemo(
    () => splitMethods ?? (splitMethod ? [splitMethod] : []),
    [splitMethod, splitMethods],
  );

  const payerMultiOptions: MultiSelectOptionProps[] = React.useMemo(
    () =>
      availablePayers.map((payer) => ({
        value: payer.id,
        label: payer.label,
      })),
    [availablePayers],
  );

  const splitMethodMultiOptions: MultiSelectOptionProps[] = React.useMemo(
    () =>
      SPLIT_METHOD_OPTIONS.filter((opt) => opt.value !== "").map((opt) => ({
        value: opt.value,
        label: opt.label,
      })),
    [],
  );

  const selectedPayerLabel = React.useMemo(() => {
    if (effectivePaidByIds.length === 0) return "Paid By: All";
    const labels = effectivePaidByIds.map(
      (id) => availablePayers.find((p) => p.id === id)?.label ?? "Selected",
    );
    return `Paid By: ${labels.join(", ")}`;
  }, [availablePayers, effectivePaidByIds]);

  const selectedSplitLabel = React.useMemo(() => {
    if (effectiveSplitMethods.length === 0) return "Split: All";
    const labels = effectiveSplitMethods.map(
      (m) => SPLIT_METHOD_OPTIONS.find((opt) => opt.value === m)?.label ?? m,
    );
    return `Split: ${labels.join(", ")}`;
  }, [effectiveSplitMethods]);

  if (controls.length === 0) {
    return null;
  }

  const lockedValue =
    isLocked === true ? "true" : isLocked === false ? "false" : "";

  const searchControl = controls.find((c) => c.control === "SEARCH");
  const nonSearchControls = controls.filter((c) => c.control !== "SEARCH");
  const showInlineAlways =
    nonSearchControls.length > 0 && nonSearchControls.length <= 2;

  const activeDropdownCount = nonSearchControls.reduce((count, ctrl) => {
    if (ctrl.key === "expenseDate") {
      if (ctrl.control === "DATE") {
        return count + (date ? 1 : 0);
      }
      return count + (dateFrom || dateTo ? 1 : 0);
    }
    if (ctrl.key === "categories") return count + (categories.length > 0 ? 1 : 0);
    if (ctrl.key === "paidByIds") return count + (effectivePaidByIds.length > 0 ? 1 : 0);
    if (ctrl.key === "splitMethods") return count + (effectiveSplitMethods.length > 0 ? 1 : 0);
    if (ctrl.key === "isLocked") return count + (isLocked !== null ? 1 : 0);
    return count;
  }, 0);

  const searchFieldLabels = (
    searchControl?.searchFields && searchControl.searchFields.length > 0
      ? searchControl.searchFields
      : ["description"]
  ).map((field) => SEARCH_FIELD_LABELS[field] ?? field);
  const searchPlaceholder = `Search by ${searchFieldLabels.join(", ")}...`;

  const renderControl = (
    ctrl: ReportSpecRequest["filterControls"][number],
    idSuffix: string,
    fullWidth: boolean,
  ) => {
    if (ctrl.key === "expenseDate" && ctrl.control === "DATE") {
      return (
        <div
          key={`${ctrl.key}${idSuffix}`}
          data-report-inspect="report-filter-bar"
          data-report-inspect-key="expenseDate"
          data-report-inspect-label="Filter: Expense Date"
          className={fullWidth ? "w-full" : "shrink-0"}
        >
          <DateInput
            id={`report-filter-date${idSuffix}`}
            data-testid={`report-filter-date${idSuffix}`}
            aria-label="Filter by expense date"
            placeholder="Expense date"
            value={date}
            onChange={(next) => onDateChange?.(next)}
            disabled={disabled}
            className="h-11 text-body-sm sm:h-9"
            containerClassName={fullWidth ? "w-full" : "w-auto shrink-0"}
          />
        </div>
      );
    }

    if (
      ctrl.key === "expenseDate" &&
      ctrl.control === "DATE_RANGE"
    ) {
      return (
        <div
          key={`${ctrl.key}${idSuffix}`}
          data-report-inspect="report-filter-bar"
          data-report-inspect-key="expenseDate"
          data-report-inspect-label="Filter: Expense Date Range"
          className={cn(
            "flex items-center gap-1.5",
            fullWidth ? "w-full flex-col sm:flex-row" : "shrink-0",
          )}
        >
          <DateInput
            id={`report-filter-date-from${idSuffix}`}
            data-testid={`report-filter-date-from${idSuffix}`}
            aria-label="Filter expense date from"
            placeholder="From date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(next) => onDateFromChange?.(next)}
            disabled={disabled}
            className="h-11 text-body-sm sm:h-9"
            containerClassName={fullWidth ? "w-full" : "w-auto shrink-0"}
          />
          <DateInput
            id={`report-filter-date-to${idSuffix}`}
            data-testid={`report-filter-date-to${idSuffix}`}
            aria-label="Filter expense date to"
            placeholder="To date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(next) => onDateToChange?.(next)}
            disabled={disabled}
            className="h-11 text-body-sm sm:h-9"
            containerClassName={fullWidth ? "w-full" : "w-auto shrink-0"}
          />
        </div>
      );
    }

    if (ctrl.key === "categories") {
      const catLabel =
        ctrl.label && ctrl.label !== ctrl.key ? ctrl.label : "Categories";
      return (
        <div
          key={`${ctrl.key}${idSuffix}`}
          data-report-inspect="report-filter-bar"
          data-report-inspect-key="categories"
          data-report-inspect-label={`Filter: ${catLabel}`}
          className={fullWidth ? "w-full" : "shrink-0"}
        >
          <MultiSelect
            id={`report-filter-categories${idSuffix}`}
            data-testid={`report-filter-categories${idSuffix}`}
            aria-label={`Filter by ${catLabel.toLowerCase()}`}
            placeholder={catLabel}
            options={categoryOptions}
            value={categories}
            onChange={onCategoriesChange}
            disabled={disabled}
            selectedLabel={
              categories.length > 0
                ? `${catLabel}: ${categories.join(", ")}`
                : `${catLabel}: All`
            }
            className={cn(
              "h-11 whitespace-nowrap text-body-sm sm:h-9",
              fullWidth ? "w-full" : "shrink-0",
            )}
          />
        </div>
      );
    }

    if (ctrl.key === "paidByIds") {
      const payerLabel =
        ctrl.label && ctrl.label !== ctrl.key ? ctrl.label : "Paid By";
      return (
        <div
          key={`${ctrl.key}${idSuffix}`}
          data-report-inspect="report-filter-bar"
          data-report-inspect-key="paidByIds"
          data-report-inspect-label={`Filter: ${payerLabel}`}
          className={fullWidth ? "w-full" : "shrink-0"}
        >
          {onPaidByIdsChange ? (
            <MultiSelect
              id={`report-filter-paid-by${idSuffix}`}
              data-testid={`report-filter-paid-by${idSuffix}`}
              aria-label="Filter by payer"
              placeholder={payerLabel}
              options={payerMultiOptions}
              value={effectivePaidByIds}
              onChange={onPaidByIdsChange}
              disabled={disabled}
              selectedLabel={
                effectivePaidByIds.length === 0
                  ? `${payerLabel}: All`
                  : selectedPayerLabel.replace(/^Paid By:/, `${payerLabel}:`)
              }
              className={cn(
                "h-11 whitespace-nowrap text-body-sm sm:h-9",
                fullWidth ? "w-full" : "shrink-0",
              )}
            />
          ) : (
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
              className="h-11 whitespace-nowrap text-body-sm sm:h-9"
              containerClassName={fullWidth ? "w-full" : "shrink-0"}
            />
          )}
        </div>
      );
    }

    if (ctrl.key === "splitMethods") {
      const splitLabel =
        ctrl.label && ctrl.label !== ctrl.key ? ctrl.label : "Split";
      return (
        <div
          key={`${ctrl.key}${idSuffix}`}
          data-report-inspect="report-filter-bar"
          data-report-inspect-key="splitMethods"
          data-report-inspect-label={`Filter: ${splitLabel}`}
          className={fullWidth ? "w-full" : "shrink-0"}
        >
          {onSplitMethodsChange ? (
            <MultiSelect
              id={`report-filter-split-method${idSuffix}`}
              data-testid={`report-filter-split-method${idSuffix}`}
              aria-label="Filter by split method"
              placeholder={splitLabel}
              options={splitMethodMultiOptions}
              value={effectiveSplitMethods}
              onChange={onSplitMethodsChange}
              disabled={disabled}
              selectedLabel={
                effectiveSplitMethods.length === 0
                  ? `${splitLabel}: All`
                  : selectedSplitLabel.replace(/^Split:/, `${splitLabel}:`)
              }
              className={cn(
                "h-11 whitespace-nowrap text-body-sm sm:h-9",
                fullWidth ? "w-full" : "shrink-0",
              )}
            />
          ) : (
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
              className="h-11 whitespace-nowrap text-body-sm sm:h-9"
              containerClassName={fullWidth ? "w-full" : "shrink-0"}
            />
          )}
        </div>
      );
    }

    if (ctrl.key === "isLocked") {
      return (
        <div
          key={`${ctrl.key}${idSuffix}`}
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
            className="h-11 whitespace-nowrap text-body-sm sm:h-9"
            containerClassName={fullWidth ? "w-full" : "shrink-0"}
          />
        </div>
      );
    }

    return null;
  };

  return (
    <Card
      variant="section"
      padding="sm"
      data-testid="report-filter-bar"
      className={cn("flex flex-nowrap items-center gap-2", className)}
    >
      {showInlineAlways ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {nonSearchControls.map((ctrl) => renderControl(ctrl, "", false))}
        </div>
      ) : (
        !compact &&
        nonSearchControls.length > 0 && (
          <div className="hidden shrink-0 flex-nowrap items-center gap-2 2xl:flex">
            {nonSearchControls.map((ctrl) => renderControl(ctrl, "", false))}
          </div>
        )
      )}

      {searchControl ? (
        <div
          data-report-inspect="report-filter-bar"
          data-report-inspect-key="search"
          data-report-inspect-label="Filter: Search"
          className="min-w-0 flex-1"
        >
          <SearchInput
            id="report-filter-description"
            data-testid="report-filter-description"
            aria-label={searchPlaceholder}
            placeholder={searchPlaceholder}
            size="sm"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onClear={() => onSearchChange("")}
            disabled={disabled}
            containerClassName="min-w-0 w-full"
          />
        </div>
      ) : (
        <div className="min-w-0 flex-1" />
      )}

      {!showInlineAlways && nonSearchControls.length > 0 && (
        <FilterPopover
          id="report-more-filters-btn"
          testId="report-more-filters-btn"
          label="Filters"
          activeCount={activeDropdownCount}
          disabled={disabled}
          align="right"
          className={compact ? undefined : "2xl:hidden"}
        >
          {nonSearchControls.map((ctrl) =>
            renderControl(ctrl, "-popover", true),
          )}
        </FilterPopover>
      )}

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
