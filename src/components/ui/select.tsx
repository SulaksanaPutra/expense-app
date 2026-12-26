"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronDown } from "lucide-react";
import { cn } from "@/utils/cn";
import { SelectMenu, type SelectOptionProps } from "./select-menu";
import {
  computeFloatingMenuPosition,
  filterSelectOptions,
  findFirstEnabledIndex,
  findLastEnabledIndex,
  findNextEnabledIndex,
} from "./utils/select-utils";

export { Dropdown } from "./dropdown";
export type { DropdownItemProps, DropdownProps } from "./dropdown";
export type { SelectOptionProps };

export interface SelectProps {
  options: SelectOptionProps[];
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  error?: string;
  variant?: "default" | "pill-select" | "searchable-select";
  size?: "sm" | "md";
  menuPlacement?: "bottom" | "top";
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  id?: string;
  selectedLabel?: React.ReactNode;
  className?: string;
  containerClassName?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "data-testid"?: string;
}

export function Select({
  options,
  value,
  onChange,
  placeholder = "Select an option",
  label,
  error,
  variant = "default",
  size = "md",
  menuPlacement = "bottom",
  searchable,
  searchPlaceholder = "Search options...",
  disabled = false,
  id,
  selectedLabel,
  className,
  containerClassName,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "data-testid": dataTestId,
}: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState<number>(-1);
  const [prevError, setPrevError] = React.useState<string | undefined>(error);
  const [shaking, setShaking] = React.useState(false);

  if (prevError !== error) {
    const hadError = Boolean(prevError);
    const hasError = Boolean(error);
    setPrevError(error);
    if (!hadError && hasError) setShaking(true);
    else if (!hasError) setShaking(false);
  }

  const generatedId = React.useId();
  const selectId = id ?? generatedId;
  const labelId = `${selectId}-label`;
  const listboxId = `${selectId}-listbox`;
  const errorId = `${selectId}-error`;
  const describedBy = [ariaDescribedBy, error ? errorId : null]
    .filter(Boolean)
    .join(" ");

  const containerRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const [portalTarget, setPortalTarget] = React.useState<Element | null>(null);

  const isSearchable = searchable ?? variant === "searchable-select";
  const selectedOption = options.find((o) => o.value === value);

  const filteredOptions = React.useMemo(
    () => filterSelectOptions(options, searchQuery, isSearchable),
    [isSearchable, options, searchQuery],
  );

  const computeMenuPosition = React.useCallback(
    () =>
      computeFloatingMenuPosition(triggerRef.current, {
        placement: menuPlacement,
        minWidth: 200,
        minSpaceBelow: 260,
        zIndex: 60,
      }),
    [menuPlacement],
  );

  const openMenu = React.useCallback(() => {
    const selectedIdx = options.findIndex(
      (opt) => opt.value === value && !opt.disabled,
    );
    const firstEnabled = findFirstEnabledIndex(options);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabled);
    const pos = computeMenuPosition();
    setMenuStyle(pos);
    if (pos && typeof document !== "undefined") {
      setPortalTarget(triggerRef.current?.closest("dialog, [role='dialog']") ?? document.body);
    } else {
      setPortalTarget(null);
    }
    setOpen(true);
    if (isSearchable) {
      queueMicrotask(() => {
        searchInputRef.current?.focus();
      });
    }
  }, [computeMenuPosition, isSearchable, options, value]);

  const containerRefCallback = React.useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      if (!node || !open) return;

      const handleOutsideClick = (e: MouseEvent) => {
        const target = e.target as Node;
        const inContainer = node.contains(target);
        const inMenu = menuRef.current?.contains(target) ?? false;
        if (!inContainer && !inMenu) {
          setOpen(false);
          setMenuStyle(null);
          setPortalTarget(null);
          setSearchQuery("");
        }
      };

      let rafId: number | null = null;
      const handleReposition = () => {
        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          setMenuStyle(computeMenuPosition());
        });
      };

      document.addEventListener("mousedown", handleOutsideClick);
      window.addEventListener("scroll", handleReposition, true);
      window.addEventListener("resize", handleReposition);
      return () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
        }
        document.removeEventListener("mousedown", handleOutsideClick);
        window.removeEventListener("scroll", handleReposition, true);
        window.removeEventListener("resize", handleReposition);
      };
    },
    [computeMenuPosition, open],
  );

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setMenuStyle(null);
    setPortalTarget(null);
    setSearchQuery("");
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const commitOption = (option: SelectOptionProps) => {
    if (option.disabled) return;
    onChange(option.value);
    closeMenu(true);
  };

  const clampedActiveIndex =
    filteredOptions.length === 0
      ? -1
      : activeIndex >= 0 && activeIndex < filteredOptions.length
        ? activeIndex
        : findFirstEnabledIndex(filteredOptions);

  const moveActiveIndex = (step: 1 | -1) => {
    const start =
      clampedActiveIndex < 0 ? (step === 1 ? -1 : 0) : clampedActiveIndex;
    const nextIdx = findNextEnabledIndex(filteredOptions, start, step);
    if (nextIdx >= 0) {
      setActiveIndex(nextIdx);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "Enter" ||
        e.key === " "
      ) {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActiveIndex(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActiveIndex(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = findFirstEnabledIndex(filteredOptions);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === "End") {
      e.preventDefault();
      const last = findLastEnabledIndex(filteredOptions);
      if (last >= 0) setActiveIndex(last);
    } else if (e.key === "Enter" || (e.key === " " && !isSearchable)) {
      e.preventDefault();
      const activeOpt = filteredOptions[clampedActiveIndex];
      if (activeOpt && !activeOpt.disabled) {
        commitOption(activeOpt);
      }
    } else if (e.key === "Tab") {
      closeMenu(false);
    }
  };

  const activeOptionId =
    open && clampedActiveIndex >= 0 && filteredOptions[clampedActiveIndex]
      ? `${selectId}-opt-${filteredOptions[clampedActiveIndex].value}`
      : undefined;

  const menuNode = open ? (
    <SelectMenu
      id={`${selectId}-menu`}
      aria-label={ariaLabel ?? label ?? placeholder}
      menuRef={menuRef}
      searchInputRef={searchInputRef}
      selectId={selectId}
      labelId={labelId}
      listboxId={listboxId}
      label={label}
      ariaLabel={ariaLabel}
      placeholder={placeholder}
      value={value}
      menuPlacement={menuPlacement}
      menuStyle={menuStyle}
      isSearchable={isSearchable}
      searchQuery={searchQuery}
      onSearchQueryChange={setSearchQuery}
      searchPlaceholder={searchPlaceholder}
      filteredOptions={filteredOptions}
      clampedActiveIndex={clampedActiveIndex}
      activeOptionId={activeOptionId}
      onActiveIndexChange={setActiveIndex}
      onCommitOption={commitOption}
      onKeyDown={handleKeyDown}
    />
  ) : null;

  return (
    <div
      ref={containerRefCallback}
      id={`${selectId}-container`}
      aria-label={ariaLabel ?? label ?? placeholder}
      onKeyDown={handleKeyDown}
      className={cn("relative flex flex-col gap-1.5", containerClassName)}
    >
      {label && (
        <label
          id={labelId}
          htmlFor={selectId}
          className="text-xs font-semibold tracking-wide text-on-surface-variant"
        >
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={selectId}
        data-testid={dataTestId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-labelledby={label ? `${labelId} ${selectId}` : undefined}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        aria-describedby={describedBy || undefined}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeMenu(false);
          } else {
            openMenu();
          }
        }}
        onAnimationEnd={() => setShaking(false)}
        className={cn(
          "inline-flex items-center justify-between gap-2 border bg-canvas text-left text-sm text-on-surface motion-transition-field",
          "field-focus-visible-ring focus-visible:outline-none",
          size === "sm"
            ? "h-11 sm:h-8 rounded-pill px-3"
            : variant === "pill-select"
              ? "h-11 sm:h-10 rounded-pill px-4"
              : "h-11 rounded-pill px-4",
          error
            ? "border-danger field-focus-ring-error"
            : "border-hairline hover:bg-surface-pearl",
          disabled
            ? "bg-surface-container-low opacity-60 cursor-not-allowed"
            : "cursor-pointer",
          shaking && "motion-input-shake",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {selectedOption?.icon && (
            <span
              className="inline-flex shrink-0 items-center"
              aria-hidden="true"
            >
              {selectedOption.icon}
            </span>
          )}
          <span className={cn("truncate", !selectedOption && "text-outline")}>
            {selectedLabel ??
              (selectedOption ? selectedOption.label : placeholder)}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-outline motion-chevron-spring",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {portalTarget && menuNode
        ? createPortal(menuNode, portalTarget)
        : menuNode}

      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-xs font-medium text-danger"
        >
          {error}
        </p>
      )}
    </div>
  );
}
