"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { cn } from "@/utils/cn";

export interface MultiSelectOptionProps {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
}

export interface MultiSelectMenuProps {
  id?: string;
  "aria-label"?: string;
  menuRef: React.RefObject<HTMLDivElement | null>;
  selectId: string;
  labelId: string;
  listboxId: string;
  label?: string;
  ariaLabel?: string;
  placeholder: string;
  dataTestId?: string;
  emptyMessage: string;
  clearLabel: string;
  options: MultiSelectOptionProps[];
  selectedSet: ReadonlySet<string>;
  selectedCount: number;
  clampedActiveIndex: number;
  menuStyle: React.CSSProperties | null;
  portalTarget: Element | null;
  onKeyDown: (e: React.KeyboardEvent) => void;
  onBlur: (e: React.FocusEvent) => void;
  onActiveIndexChange: (idx: number) => void;
  onToggleOption: (option: MultiSelectOptionProps) => void;
  onClear: () => void;
}

export function MultiSelectMenu({
  id,
  "aria-label": ariaLabelProp,
  menuRef,
  selectId,
  labelId,
  listboxId,
  label,
  ariaLabel,
  placeholder,
  dataTestId,
  emptyMessage,
  clearLabel,
  options,
  selectedSet,
  selectedCount,
  clampedActiveIndex,
  menuStyle,
  portalTarget,
  onKeyDown,
  onBlur,
  onActiveIndexChange,
  onToggleOption,
  onClear,
}: MultiSelectMenuProps) {
  const menuNode = (
    <div
      ref={menuRef}
      id={id ?? `${selectId}-menu`}
      data-testid={dataTestId ? `${dataTestId}-menu` : undefined}
      aria-label={ariaLabelProp ?? ariaLabel ?? label ?? placeholder}
      onKeyDown={onKeyDown}
      onBlur={onBlur}
      style={menuStyle ?? undefined}
      className="motion-popover-in motion-reduce:animate-none z-50 flex min-w-50 flex-col overflow-hidden rounded-panel border border-hairline bg-canvas p-1.5 shadow-lg"
    >
      <ul
        id={listboxId}
        role="listbox"
        aria-multiselectable="true"
        aria-labelledby={label ? labelId : undefined}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        className="min-h-0 max-h-60 flex-1 overflow-y-auto"
      >
        {options.length === 0 ? (
          <li className="px-3 py-2 text-body-sm text-outline">
            {emptyMessage}
          </li>
        ) : (
          options.map((option, idx) => {
            const isSelected = selectedSet.has(option.value);
            const isActive = idx === clampedActiveIndex;
            const optId = `${selectId}-opt-${idx}`;

            return (
              <li
                key={option.value}
                id={optId}
                role="option"
                aria-label={option.label}
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                onMouseDown={(e) => {
                  e.preventDefault();
                }}
                onMouseEnter={() => {
                  if (!option.disabled) onActiveIndexChange(idx);
                }}
                onClick={() => onToggleOption(option)}
                className={cn(
                  "flex min-h-11 sm:min-h-9 items-center gap-2.5 rounded-sm px-3 py-2 text-body-sm transition-colors motion-reduce:transition-none",
                  option.disabled
                    ? "cursor-not-allowed opacity-45"
                    : "cursor-pointer",
                  isActive && !option.disabled && "bg-surface-container-low",
                  isSelected && "font-medium text-on-surface",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-xs border transition-colors motion-reduce:transition-none",
                    isSelected
                      ? "border-primary bg-primary text-on-primary"
                      : "border-outline-variant bg-canvas",
                  )}
                >
                  {isSelected && (
                    <Check className="h-3 w-3" strokeWidth={2.5} />
                  )}
                </span>
                {option.icon && (
                  <span
                    className="inline-flex shrink-0 items-center"
                    aria-hidden="true"
                  >
                    {option.icon}
                  </span>
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{option.label}</span>
                  {option.description && (
                    <span className="truncate text-label-sm font-normal text-outline">
                      {option.description}
                    </span>
                  )}
                </span>
              </li>
            );
          })
        )}
      </ul>

      {selectedCount > 0 && (
        <div className="mt-1 flex shrink-0 items-center justify-between gap-2 border-t border-divider-soft px-2 pt-1.5 pb-0.5">
          <span className="text-label-sm font-medium text-outline tabular-nums">
            {selectedCount} selected
          </span>
          <button
            id={`${selectId}-clear`}
            type="button"
            aria-label={clearLabel}
            data-multiselect-action="clear"
            onClick={onClear}
            className="cursor-pointer rounded-pill px-2.5 py-1 text-label-md font-semibold text-primary transition-colors hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 motion-reduce:transition-none"
          >
            {clearLabel}
          </button>
        </div>
      )}
    </div>
  );

  return portalTarget ? createPortal(menuNode, portalTarget) : menuNode;
}
