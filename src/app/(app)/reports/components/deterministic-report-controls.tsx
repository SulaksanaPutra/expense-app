"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type {
  DeterministicOptionGroup,
  DeterministicOptionGroupKey,
  DeterministicReportOptionCatalog,
} from "@/utils/ai-report-ui-types";
import { cn } from "@/utils/cn";

export interface DeterministicReportControlsProps {
  catalog: DeterministicReportOptionCatalog;
  onSelectOption: (
    key: DeterministicOptionGroupKey,
    value: string | string[] | boolean | null,
  ) => void;
  compact?: boolean;
  disabled?: boolean;
}

function mapToggleOptionValue(value: string): boolean | null {
  if (value === "locked" || value === "true") {
    return true;
  }
  if (value === "unlocked" || value === "false") {
    return false;
  }
  return null;
}

interface OptionGroupRowProps {
  group: DeterministicOptionGroup;
  compact: boolean;
  disabled: boolean;
  onSelectOption: DeterministicReportControlsProps["onSelectOption"];
}

function OptionGroupRow({
  group,
  compact,
  disabled,
  onSelectOption,
}: OptionGroupRowProps) {
  const selectedValues = React.useMemo(
    () => group.options.filter((opt) => opt.selected).map((opt) => opt.value),
    [group.options],
  );

  const hasMaxSelections =
    group.selectionMode === "multi" && typeof group.maxSelections === "number";
  const maxReached =
    hasMaxSelections && selectedValues.length >= (group.maxSelections ?? 0);

  return (
    <div
      data-testid={`deterministic-group-${group.key}`}
      className={cn(compact ? "space-y-1" : "space-y-1.5")}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-label-sm font-medium text-ink">
          {group.label}
        </span>
        {hasMaxSelections && (
          <span className="text-label-sm text-outline">
            {selectedValues.length}/{group.maxSelections} max
          </span>
        )}
      </div>

      {group.selectionMode === "text" ? (
        <Input
          id={`deterministic-option-${group.key}-input`}
          data-testid={`deterministic-option-${group.key}-input`}
          aria-label={group.label}
          placeholder={`Filter by ${group.label.toLowerCase()}...`}
          size="sm"
          value={group.textValue ?? ""}
          disabled={disabled}
          onChange={(e) => onSelectOption(group.key, e.target.value)}
        />
      ) : (
        <div
          role="group"
          aria-label={group.label}
          className="flex flex-wrap gap-1.5"
        >
          {group.options.map((opt) => {
            const isOptionDisabled =
              disabled ||
              Boolean(opt.disabled) ||
              (group.selectionMode === "multi" && !opt.selected && maxReached);

            const handleClick = () => {
              if (group.selectionMode === "multi") {
                const nextValues = opt.selected
                  ? selectedValues.filter((v) => v !== opt.value)
                  : [...selectedValues, opt.value];
                onSelectOption(group.key, nextValues);
                return;
              }

              if (group.selectionMode === "toggle") {
                onSelectOption(group.key, mapToggleOptionValue(opt.value));
                return;
              }

              onSelectOption(group.key, opt.value);
            };

            return (
              <Button
                key={`${group.key}-${opt.value}`}
                id={`deterministic-option-${group.key}-${opt.value}`}
                data-testid={`deterministic-option-${group.key}-${opt.value}`}
                type="button"
                variant={opt.selected ? "primary" : "secondary"}
                size="sm"
                aria-label={`${group.label}: ${opt.label}`}
                aria-pressed={opt.selected}
                disabled={isOptionDisabled}
                onClick={handleClick}
                className={cn(
                  "h-auto rounded-pill text-xs font-medium",
                  compact ? "px-2 py-0.5" : "px-2.5 py-1",
                )}
              >
                {opt.label}
              </Button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function DeterministicReportControls({
  catalog,
  onSelectOption,
  compact = false,
  disabled = false,
}: DeterministicReportControlsProps) {
  return (
    <div
      data-testid="deterministic-report-controls"
      className={cn(
        "rounded-panel border border-hairline bg-surface-pearl text-on-surface",
        compact ? "space-y-2.5 p-2.5" : "space-y-3.5 p-3",
      )}
    >
      {catalog.filters.length > 0 && (
        <section
          aria-label="Filters"
          className={cn(compact ? "space-y-2" : "space-y-2.5")}
        >
          <h4 className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            Filters
          </h4>
          <div className={cn(compact ? "space-y-2" : "space-y-2.5")}>
            {catalog.filters.map((group) => (
              <OptionGroupRow
                key={group.key}
                group={group}
                compact={compact}
                disabled={disabled}
                onSelectOption={onSelectOption}
              />
            ))}
          </div>
        </section>
      )}

      {catalog.behaviors.length > 0 && (
        <section
          aria-label="Report Behaviors"
          className={cn(
            catalog.filters.length > 0 && "border-t border-divider-soft pt-2.5",
            compact ? "space-y-2" : "space-y-2.5",
          )}
        >
          <h4 className="text-label-sm font-semibold uppercase tracking-wider text-outline">
            Report Behaviors
          </h4>
          <div className={cn(compact ? "space-y-2" : "space-y-2.5")}>
            {catalog.behaviors.map((group) => (
              <OptionGroupRow
                key={group.key}
                group={group}
                compact={compact}
                disabled={disabled}
                onSelectOption={onSelectOption}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
