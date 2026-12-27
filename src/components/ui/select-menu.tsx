"use client";

import * as React from "react";
import { Check, Search } from "lucide-react";
import { cn } from "@/utils/cn";
export interface SelectOptionProps {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
}

export interface SelectMenuProps {
  id?: string;
  "aria-label"?: string;
  menuRef: React.RefObject<HTMLDivElement | null>;
  searchInputRef: React.RefObject<HTMLInputElement | null>;
  selectId: string;
  labelId: string;
  listboxId: string;
  label?: string;
  ariaLabel?: string;
  placeholder: string;
  value?: string;
  menuPlacement: "bottom" | "top";
  menuStyle: React.CSSProperties | null;
  isSearchable: boolean;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
  searchPlaceholder: string;
  filteredOptions: SelectOptionProps[];
  clampedActiveIndex: number;
  activeOptionId?: string;
  onActiveIndexChange: (idx: number) => void;
  onCommitOption: (option: SelectOptionProps) => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}

export function SelectMenu({
  id,
  "aria-label": ariaLabelProp,
  menuRef,
  searchInputRef,
  selectId,
  labelId,
  listboxId,
  label,
  ariaLabel,
  placeholder,
  value,
  menuPlacement,
  menuStyle,
  isSearchable,
  searchQuery,
  onSearchQueryChange,
  searchPlaceholder,
  filteredOptions,
  clampedActiveIndex,
  activeOptionId,
  onActiveIndexChange,
  onCommitOption,
  onKeyDown,
}: SelectMenuProps) {
  return (
    <div
      ref={menuRef}
      id={id ?? `${selectId}-menu`}
      aria-label={ariaLabelProp ?? ariaLabel ?? label ?? placeholder}
      onKeyDown={onKeyDown}
      style={
        menuStyle
          ? {
              ...menuStyle,
              maxHeight: menuStyle.maxHeight ?? 240,
            }
          : undefined
      }
      className={cn(
        "motion-popover-in z-50 flex min-w-50 flex-col overflow-hidden rounded-panel border border-hairline bg-canvas p-1.5 shadow-lg",
        !menuStyle && "absolute left-0 w-full",
        !menuStyle &&
          (menuPlacement === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5"),
      )}
    >
      {isSearchable && (
        <div className="mb-1.5 flex shrink-0 items-center gap-2 rounded-pill border border-hairline bg-surface-container-low px-3 py-1.5">
          <Search
            className="h-3.5 w-3.5 shrink-0 text-outline"
            aria-hidden="true"
          />
          <input
            ref={searchInputRef}
            id={`${selectId}-search`}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            aria-controls={listboxId}
            aria-activedescendant={activeOptionId}
            className="w-full min-w-0 bg-transparent text-body-sm text-on-surface placeholder:text-outline focus:outline-none"
          />
        </div>
      )}
      <ul
        id={listboxId}
        role="listbox"
        aria-labelledby={label ? labelId : undefined}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        aria-activedescendant={activeOptionId}
        className="min-h-0 flex-1 max-h-60 overflow-y-auto"
      >
        {filteredOptions.length === 0 ? (
          <li className="px-3 py-2 text-body-sm text-outline">
            No matching options
          </li>
        ) : (
          filteredOptions.map((option, idx) => {
            const isSelected = option.value === value;
            const isActive = idx === clampedActiveIndex;
            const optId = `${selectId}-opt-${option.value}`;

            return (
              <li
                key={option.value}
                id={optId}
                role="option"
                aria-label={option.label}
                aria-selected={isSelected}
                aria-disabled={option.disabled || undefined}
                onMouseEnter={() => {
                  if (!option.disabled) onActiveIndexChange(idx);
                }}
                onClick={() => onCommitOption(option)}
                className={cn(
                  "flex min-h-11 sm:min-h-9 items-center justify-between gap-2 rounded-sm px-3 py-2 text-body-sm transition-colors",
                  option.disabled
                    ? "opacity-45 cursor-not-allowed"
                    : "cursor-pointer",
                  isActive && !option.disabled && "bg-surface-container-low",
                  isSelected && "font-semibold text-primary",
                )}
              >
                <span className="flex min-w-0 items-center gap-2">
                  {option.icon && (
                    <span
                      className="inline-flex shrink-0 items-center"
                      aria-hidden="true"
                    >
                      {option.icon}
                    </span>
                  )}
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate">{option.label}</span>
                    {option.description && (
                      <span className="truncate text-label-sm font-normal text-outline">
                        {option.description}
                      </span>
                    )}
                  </span>
                </span>
                {isSelected && (
                  <Check
                    className="h-4 w-4 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })
        )}
      </ul>
    </div>
  );
}
