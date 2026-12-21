"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select } from "@/components/ui/select";
import type { ReportSpecRequest } from "@/dto/report-templates";
import type { ReportExecutionDataResource } from "@/dto/reports";
import {
  DEFAULT_REPORT_CATEGORIES,
  resolveReportSortField,
} from "@/app/(app)/reports/utils/report-viewer-helpers";

export interface AiBuilderDefaultBehaviorFormProps {
  mode: "sort" | "filter";
  columns: ReportExecutionDataResource["columns"];
  enabledSortFields: readonly string[];
  initialCategories: string[];
  disabled?: boolean;
  onCancel: () => void;
  onSubmitSort: (
    rules: Array<{
      field: ReportSpecRequest["sort"]["field"];
      direction: ReportSpecRequest["sort"]["direction"];
    }>,
  ) => void;
  onSubmitFilters: (categories: string[]) => void;
}

export function AiBuilderDefaultBehaviorForm({
  mode,
  columns,
  enabledSortFields,
  initialCategories,
  disabled = false,
  onCancel,
  onSubmitSort,
  onSubmitFilters,
}: AiBuilderDefaultBehaviorFormProps) {
  const [sortRules, setSortRules] = React.useState<
    Array<{
      field: ReportSpecRequest["sort"]["field"];
      direction: ReportSpecRequest["sort"]["direction"];
    }>
  >([]);
  const [sortStep, setSortStep] = React.useState<"field" | "direction">(
    "field",
  );
  const [pendingField, setPendingField] = React.useState<string>(
    () => enabledSortFields[0] ?? "",
  );
  const [pendingDirection, setPendingDirection] = React.useState<
    ReportSpecRequest["sort"]["direction"]
  >("DESC");
  const [selectedCategories, setSelectedCategories] =
    React.useState<string[]>(initialCategories);

  const labelByField = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const col of columns) {
      map.set(resolveReportSortField(col.key), col.label);
    }
    return map;
  }, [columns]);

  const remainingFieldOptions = React.useMemo(() => {
    const used = new Set(sortRules.map((rule) => rule.field));
    return enabledSortFields
      .filter((field) => !used.has(field as ReportSpecRequest["sort"]["field"]))
      .map((field) => ({
        label: labelByField.get(field) ?? field,
        value: field,
      }));
  }, [enabledSortFields, labelByField, sortRules]);

  const activeField =
    remainingFieldOptions.find((opt) => opt.value === pendingField)?.value ??
    remainingFieldOptions[0]?.value ??
    "";

  if (mode === "filter") {
    const toggleCategory = (category: string) => {
      setSelectedCategories((prev) =>
        prev.includes(category)
          ? prev.filter((item) => item !== category)
          : [...prev, category],
      );
    };

    return (
      <form
        id="ai-builder-default-filter-form"
        data-testid="ai-builder-default-behavior-form"
        aria-label="Always-active filters"
        className="flex shrink-0 flex-col gap-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (!disabled) onSubmitFilters(selectedCategories);
        }}
      >
        <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
          <span className="font-medium">Always-active filters</span>
          <span>{selectedCategories.length} selected</span>
        </div>

        <div
          role="group"
          aria-label="Always-active category chips"
          className="flex flex-wrap gap-1.5"
        >
          {DEFAULT_REPORT_CATEGORIES.map((category, idx) => {
            const selected = selectedCategories.includes(category);
            return (
              <Button
                key={category}
                id={`ai-builder-default-filter-chip-${idx}`}
                data-testid={`ai-builder-default-filter-chip-${idx}`}
                type="button"
                variant={selected ? "primary" : "secondary"}
                size="sm"
                aria-label={category}
                aria-pressed={selected}
                disabled={disabled}
                onClick={() => toggleCategory(category)}
              >
                {category}
              </Button>
            );
          })}
        </div>

        <div className="flex items-center justify-end gap-2">
          <Button
            id="ai-builder-default-filter-cancel"
            data-testid="ai-builder-default-behavior-cancel"
            type="button"
            variant="secondary"
            size="sm"
            aria-label="Cancel default behavior"
            disabled={disabled}
            onClick={onCancel}
          >
            Cancel
          </Button>
          <Button
            id="ai-builder-default-filter-submit"
            data-testid="ai-builder-default-behavior-submit"
            type="submit"
            variant="primary"
            size="sm"
            aria-label="Apply"
            disabled={disabled}
          >
            Apply
          </Button>
        </div>
      </form>
    );
  }

  const hasMoreFields = remainingFieldOptions.length > 0;

  return (
    <form
      id="ai-builder-default-sort-form"
      data-testid="ai-builder-default-behavior-form"
      aria-label="Default sort by"
      className="flex shrink-0 flex-col gap-2.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (sortStep === "field") {
          if (!activeField) {
            if (sortRules.length > 0) onSubmitSort(sortRules);
            return;
          }
          setPendingField(activeField);
          setSortStep("direction");
          return;
        }
        const nextRules = [
          ...sortRules,
          {
            field: activeField as ReportSpecRequest["sort"]["field"],
            direction: pendingDirection,
          },
        ];
        const nextRemaining = enabledSortFields.filter(
          (field) => !nextRules.some((rule) => rule.field === field),
        );
        if (nextRemaining.length === 0) {
          onSubmitSort(nextRules);
          return;
        }
        setSortRules(nextRules);
        setPendingField(nextRemaining[0] ?? "");
        setPendingDirection("DESC");
        setSortStep("field");
      }}
    >
      <div className="flex items-center justify-between gap-2 text-xs text-on-surface-variant">
        <span className="font-medium">
          {sortStep === "field"
            ? sortRules.length === 0
              ? "Select sort field"
              : "Add another sort field or finish"
            : `Order for ${labelByField.get(activeField) ?? activeField}`}
        </span>
        <span>{sortRules.length} added</span>
      </div>

      {sortRules.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {sortRules.map((rule, idx) => (
            <Badge key={rule.field} tone="neutral" size="sm">
              {`${idx + 1}. ${labelByField.get(rule.field) ?? rule.field} (${rule.direction})`}
            </Badge>
          ))}
        </div>
      ) : null}

      {sortStep === "field" && hasMoreFields ? (
        <Select
          id="ai-builder-default-sort-field"
          data-testid="ai-builder-default-sort-field"
          aria-label="Default sort column"
          placeholder="Select enabled column"
          menuPlacement="top"
          options={remainingFieldOptions}
          value={activeField}
          onChange={setPendingField}
          disabled={disabled}
        />
      ) : null}

      {sortStep === "direction" ? (
        <SegmentedControl
          id="ai-builder-default-sort-order"
          data-testid="ai-builder-default-sort-order"
          idPrefix="ai-builder-default-order"
          role="radiogroup"
          ariaLabel="Default sort order"
          fullWidth
          value={pendingDirection}
          onChange={(val) =>
            setPendingDirection(val as ReportSpecRequest["sort"]["direction"])
          }
          options={[
            { label: "Descending", value: "DESC" },
            { label: "Ascending", value: "ASC" },
          ]}
        />
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button
          id="ai-builder-default-behavior-cancel"
          data-testid="ai-builder-default-behavior-cancel"
          type="button"
          variant="secondary"
          size="sm"
          aria-label="Cancel default behavior"
          disabled={disabled}
          onClick={onCancel}
        >
          Cancel
        </Button>
        {sortStep === "field" && sortRules.length > 0 ? (
          <Button
            id="ai-builder-default-behavior-done"
            data-testid="ai-builder-default-behavior-done"
            type="button"
            variant="primary"
            size="sm"
            aria-label="Done"
            disabled={disabled}
            onClick={() => onSubmitSort(sortRules)}
          >
            Done
          </Button>
        ) : null}
        {sortStep === "direction" || hasMoreFields ? (
          <Button
            id="ai-builder-default-behavior-submit"
            data-testid="ai-builder-default-behavior-submit"
            type="submit"
            variant={
              sortStep === "field" && sortRules.length > 0
                ? "secondary"
                : "primary"
            }
            size="sm"
            aria-label="Next"
            disabled={disabled || (sortStep === "field" && !activeField)}
          >
            Next
          </Button>
        ) : null}
      </div>
    </form>
  );
}
