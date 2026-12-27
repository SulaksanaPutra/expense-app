"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/utils/cn";
import { Badge } from "./badge";
import {
  MultiSelectMenu,
  type MultiSelectOptionProps,
} from "./multi-select-menu";
import {
  computeFloatingMenuPosition,
  findFirstEnabledIndex,
  findLastEnabledIndex,
  findNextEnabledIndex,
} from "./utils/select-utils";

export type { MultiSelectOptionProps };

export interface MultiSelectProps {
  options: MultiSelectOptionProps[];
  value: string[];
  onChange: (value: string[]) => void;
  placeholder?: string;
  label?: string;
  error?: string;
  menuPlacement?: "bottom" | "top";
  align?: "left" | "right";
  disabled?: boolean;
  id?: string;
  selectedLabel?: React.ReactNode;
  clearLabel?: string;
  emptyMessage?: string;
  className?: string;
  containerClassName?: string;
  "aria-label"?: string;
  "aria-describedby"?: string;
  "data-testid"?: string;
}

export function MultiSelect({
  options,
  value,
  onChange,
  placeholder = "Select options",
  label,
  error,
  menuPlacement = "bottom",
  align = "left",
  disabled = false,
  id,
  selectedLabel,
  clearLabel = "Clear",
  emptyMessage = "No options available",
  className,
  containerClassName,
  "aria-label": ariaLabel,
  "aria-describedby": ariaDescribedBy,
  "data-testid": dataTestId,
}: MultiSelectProps) {
  const [open, setOpen] = React.useState(false);
  const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties | null>(
    null,
  );
  const [portalTarget, setPortalTarget] = React.useState<Element | null>(null);
  const [activeIndex, setActiveIndex] = React.useState<number>(-1);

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

  const selectedSet = React.useMemo(() => new Set(value), [value]);
  const selectedOptions = React.useMemo(
    () => options.filter((opt) => selectedSet.has(opt.value)),
    [options, selectedSet],
  );
  const selectedCount = selectedOptions.length;

  const computeMenuPosition = React.useCallback((): React.CSSProperties => {
    const computed = computeFloatingMenuPosition(triggerRef.current, {
      placement: menuPlacement,
      align,
      minWidth: 220,
      minSpaceBelow: 260,
      zIndex: 60,
    });
    if (computed) return computed;
    return {
      position: "fixed",
      zIndex: 60,
      top: 0,
      left: 0,
      minWidth: 220,
      maxHeight: 280,
    };
  }, [align, menuPlacement]);

  const openMenu = React.useCallback(
    (initialDirection: "first" | "last" = "first") => {
      const initialIdx =
        initialDirection === "last"
          ? findLastEnabledIndex(options)
          : findFirstEnabledIndex(options);
      setActiveIndex(initialIdx);
      setMenuStyle(computeMenuPosition());
      if (typeof document !== "undefined") {
        setPortalTarget(
          triggerRef.current?.closest("dialog, [role='dialog']") ??
            document.body,
        );
      } else {
        setPortalTarget(null);
      }
      setOpen(true);
    },
    [computeMenuPosition, options],
  );

  const closeMenu = React.useCallback((restoreFocus = false) => {
    setOpen(false);
    setMenuStyle(null);
    setPortalTarget(null);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const containerRefCallback = React.useCallback(
    (node: HTMLDivElement | null) => {
      containerRef.current = node;
      if (!node || !open) return;

      const handleOutsideClick = (e: MouseEvent) => {
        const target = e.target as Node;
        const inContainer = containerRef.current?.contains(target) ?? false;
        const inMenu = menuRef.current?.contains(target) ?? false;
        if (!inContainer && !inMenu) {
          closeMenu(false);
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
    [closeMenu, computeMenuPosition, open],
  );

  const toggleOption = React.useCallback(
    (option: MultiSelectOptionProps) => {
      if (option.disabled) return;
      if (selectedSet.has(option.value)) {
        onChange(value.filter((v) => v !== option.value));
      } else {
        onChange([...value, option.value]);
      }
    },
    [onChange, selectedSet, value],
  );

  const handleClear = React.useCallback(() => {
    if (disabled || value.length === 0) return;
    onChange([]);
    triggerRef.current?.focus();
  }, [disabled, onChange, value.length]);

  const handleBlur = React.useCallback(
    (e: React.FocusEvent) => {
      if (!open) return;
      const nextTarget = e.relatedTarget as Node | null;
      const inContainer = nextTarget
        ? (containerRef.current?.contains(nextTarget) ?? false)
        : false;
      const inMenu = nextTarget
        ? (menuRef.current?.contains(nextTarget) ?? false)
        : false;
      if (!inContainer && !inMenu) {
        closeMenu(false);
      }
    },
    [closeMenu, open],
  );

  const clampedActiveIndex =
    options.length === 0
      ? -1
      : activeIndex >= 0 && activeIndex < options.length
        ? activeIndex
        : findFirstEnabledIndex(options);

  const moveActiveIndex = (step: 1 | -1) => {
    const start =
      clampedActiveIndex < 0 ? (step === 1 ? -1 : 0) : clampedActiveIndex;
    const nextIdx = findNextEnabledIndex(options, start, step);
    if (nextIdx >= 0) {
      setActiveIndex(nextIdx);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    const target = e.target as HTMLElement | null;
    const isClearButton = target?.dataset.multiselectAction === "clear";

    if (!open) {
      if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu("first");
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        openMenu("last");
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      e.nativeEvent.stopPropagation();
      closeMenu(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActiveIndex(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActiveIndex(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = findFirstEnabledIndex(options);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === "End") {
      e.preventDefault();
      const last = findLastEnabledIndex(options);
      if (last >= 0) setActiveIndex(last);
    } else if ((e.key === "Enter" || e.key === " ") && !isClearButton) {
      e.preventDefault();
      const activeOpt = options[clampedActiveIndex];
      if (activeOpt && !activeOpt.disabled) {
        toggleOption(activeOpt);
      }
    }
  };

  const activeOptionId =
    open && clampedActiveIndex >= 0 && options[clampedActiveIndex]
      ? `${selectId}-opt-${clampedActiveIndex}`
      : undefined;

  const triggerRefCallback = React.useCallback(
    (node: HTMLButtonElement | null) => {
      triggerRef.current = node;
      if (!node || !open || !activeOptionId) return;
      const activeEl = document.getElementById(activeOptionId);
      if (activeEl) {
        activeEl.scrollIntoView?.({ block: "nearest" });
        return;
      }
      const rafId = window.requestAnimationFrame(() => {
        document
          .getElementById(activeOptionId)
          ?.scrollIntoView?.({ block: "nearest" });
      });
      return () => {
        window.cancelAnimationFrame(rafId);
      };
    },
    [activeOptionId, open],
  );

  const summaryText = React.useMemo(() => {
    if (selectedCount === 0) return placeholder;
    if (selectedCount === 1) return selectedOptions[0].label;
    return selectedOptions.map((o) => o.label).join(", ");
  }, [placeholder, selectedCount, selectedOptions]);

  return (
    <div
      ref={containerRefCallback}
      id={`${selectId}-container`}
      aria-label={ariaLabel ?? label ?? placeholder}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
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
        ref={triggerRefCallback}
        id={selectId}
        data-testid={dataTestId}
        type="button"
        role="combobox"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-activedescendant={open ? activeOptionId : undefined}
        aria-labelledby={label ? `${labelId} ${selectId}` : undefined}
        aria-label={!label ? (ariaLabel ?? placeholder) : undefined}
        aria-describedby={describedBy || undefined}
        aria-invalid={error ? "true" : undefined}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeMenu(false);
          } else {
            openMenu("first");
          }
        }}
        className={cn(
          "inline-flex h-11 sm:h-10 items-center justify-between gap-2 rounded-pill border bg-canvas px-4 text-left text-sm text-on-surface motion-transition-field",
          "field-focus-visible-ring focus-visible:outline-none",
          error
            ? "border-danger field-focus-ring-error"
            : selectedCount > 0
              ? "border-primary/40 hover:bg-surface-pearl"
              : "border-hairline hover:bg-surface-pearl",
          disabled
            ? "cursor-not-allowed bg-surface-container-low opacity-60"
            : "cursor-pointer",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={cn(
              "truncate",
              selectedCount === 0 && !selectedLabel && "text-outline",
            )}
          >
            {selectedLabel ?? summaryText}
          </span>
          {selectedCount > 0 && (
            <Badge
              tone="info"
              size="sm"
              data-testid={dataTestId ? `${dataTestId}-count` : undefined}
              className="shrink-0 px-2 py-0.5 tabular-nums"
            >
              {selectedCount}
            </Badge>
          )}
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-outline motion-chevron-spring motion-reduce:transition-none",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {open && (
        <MultiSelectMenu
          id={`${selectId}-menu`}
          aria-label={ariaLabel ?? label ?? placeholder}
          menuRef={menuRef}
          selectId={selectId}
          labelId={labelId}
          listboxId={listboxId}
          label={label}
          ariaLabel={ariaLabel}
          placeholder={placeholder}
          dataTestId={dataTestId}
          emptyMessage={emptyMessage}
          clearLabel={clearLabel}
          options={options}
          selectedSet={selectedSet}
          selectedCount={selectedCount}
          clampedActiveIndex={clampedActiveIndex}
          menuStyle={menuStyle}
          portalTarget={portalTarget}
          onKeyDown={handleKeyDown}
          onBlur={handleBlur}
          onActiveIndexChange={setActiveIndex}
          onToggleOption={toggleOption}
          onClear={handleClear}
        />
      )}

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
