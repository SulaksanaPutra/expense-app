"use client";

import * as React from "react";
import { cn } from "@/utils/cn";

export interface SegmentedOptionProps<T extends string = string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
  disabled?: boolean;
  badge?: React.ReactNode;
  panelId?: string;
  "aria-controls"?: string;
}

export interface SegmentedControlProps<T extends string = string> {
  options: Array<SegmentedOptionProps<T>>;
  value: T;
  onChange: (value: T) => void;
  variant?: "pill-tabs" | "split-method";
  size?: "sm" | "md";
  role?: "tablist" | "radiogroup";
  ariaLabel?: string;
  fullWidth?: boolean;
  id?: string;
  "data-testid"?: string;
  idPrefix?: string;
  className?: string;
  tabClassName?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  variant = "split-method",
  size = "md",
  role = "tablist",
  ariaLabel = "Options",
  fullWidth = false,
  id,
  "data-testid": dataTestId,
  idPrefix,
  className,
  tabClassName,
}: SegmentedControlProps<T>) {
  const generatedPrefix = React.useId();
  const prefix = idPrefix ?? generatedPrefix;
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const [pillStyle, setPillStyle] = React.useState<{
    left: number;
    width: number;
  } | null>(null);
  const isRadioGroup = role === "radiogroup";

  const activeIndex = options.findIndex((o) => o.value === value);
  const optionsKey = options.map((o) => `${o.value}:${o.label}`).join("|");

  const containerRef = React.useCallback(
    (container: HTMLDivElement | null) => {
      void optionsKey;
      const activeEl = activeIndex >= 0 ? itemRefs.current[activeIndex] : null;
      const measure = () => {
        if (!activeEl || activeEl.offsetWidth === 0) {
          setPillStyle(null);
          return;
        }
        setPillStyle({
          left: Math.round(activeEl.offsetLeft),
          width: Math.round(activeEl.offsetWidth),
        });
      };

      measure();
      const rafId = requestAnimationFrame(measure);
      let cancelled = false;
      if (typeof document !== "undefined" && document.fonts?.ready) {
        void document.fonts.ready.then(() => {
          if (!cancelled) measure();
        });
      }

      if (!activeEl) {
        return () => {
          cancelled = true;
          cancelAnimationFrame(rafId);
        };
      }
      let observer: ResizeObserver | null = null;
      if (typeof ResizeObserver !== "undefined") {
        observer = new ResizeObserver(measure);
        observer.observe(activeEl);
        if (container) {
          observer.observe(container);
        }
      }
      window.addEventListener("resize", measure);
      return () => {
        cancelled = true;
        cancelAnimationFrame(rafId);
        observer?.disconnect();
        window.removeEventListener("resize", measure);
      };
    },
    [activeIndex, optionsKey],
  );

  const selectAndFocus = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    itemRefs.current[index]?.focus();
    onChange(option.value);
  };

  const findNextEnabledIndex = (start: number, step: 1 | -1): number => {
    const len = options.length;
    for (let offset = 1; offset <= len; offset += 1) {
      const idx = (start + step * offset + len) % len;
      if (!options[idx]?.disabled) return idx;
    }
    return start;
  };

  const handleKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (options.length === 0) return;

    if (e.key === "ArrowRight" || (isRadioGroup && e.key === "ArrowDown")) {
      e.preventDefault();
      selectAndFocus(findNextEnabledIndex(index, 1));
    } else if (e.key === "ArrowLeft" || (isRadioGroup && e.key === "ArrowUp")) {
      e.preventDefault();
      selectAndFocus(findNextEnabledIndex(index, -1));
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = options.findIndex((o) => !o.disabled);
      if (first >= 0) selectAndFocus(first);
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = options.length - 1; i >= 0; i -= 1) {
        if (!options[i]?.disabled) {
          selectAndFocus(i);
          break;
        }
      }
    }
  };

  const containerStyle =
    variant === "pill-tabs"
      ? "bg-surface-container-low border border-hairline/80 p-1 rounded-pill"
      : "bg-surface-container-low border border-hairline/80 p-1 rounded-pill";

  return (
    <div
      ref={containerRef}
      id={id}
      data-testid={dataTestId}
      role={role}
      aria-label={ariaLabel}
      className={cn(
        "relative inline-flex max-w-full flex-nowrap items-center gap-1",
        size === "sm" ? "h-8" : "h-10",
        fullWidth
          ? "w-full overflow-hidden"
          : "overflow-x-auto overflow-y-hidden scrollbar-none",
        containerStyle,
        className,
      )}
    >
      {pillStyle && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-1 bottom-1 left-0 z-0 rounded-pill bg-primary shadow-xs motion-transition-segmented motion-reduce:transition-none"
          style={{
            width: pillStyle.width,
            transform: `translateX(${pillStyle.left}px)`,
          }}
        />
      )}
      {options.map((option, idx) => {
        const isSelected = option.value === value;
        const tabId = `${prefix}-tab-${option.value}`;
        const ariaControls = option["aria-controls"] ?? option.panelId;

        const activeTabStyle = pillStyle
          ? "bg-transparent text-on-primary border border-transparent"
          : "bg-primary text-on-primary border border-transparent";
        const inactiveTabStyle =
          "bg-transparent text-on-surface-variant hover:text-on-surface border border-transparent";

        return (
          <button
            key={option.value}
            ref={(el) => {
              itemRefs.current[idx] = el;
            }}
            id={tabId}
            type="button"
            role={isRadioGroup ? "radio" : "tab"}
            aria-label={option.label}
            aria-selected={!isRadioGroup ? isSelected : undefined}
            aria-checked={isRadioGroup ? isSelected : undefined}
            aria-controls={!isRadioGroup ? ariaControls : undefined}
            tabIndex={isSelected ? 0 : -1}
            disabled={option.disabled}
            onClick={() => {
              if (!option.disabled) onChange(option.value);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={cn(
              "relative z-10 inline-flex h-full items-center justify-center gap-1.5 rounded-pill py-0 font-medium whitespace-nowrap tabular-nums",
              variant === "pill-tabs"
                ? "transition-colors duration-150 motion-reduce:transition-none"
                : "transition-colors duration-150 motion-reduce:transition-none",
              fullWidth
                ? size === "sm"
                  ? "min-w-0 flex-auto truncate px-2 text-xs sm:px-3"
                  : "min-w-0 flex-auto truncate px-2 text-label-sm sm:px-3 sm:text-body-sm"
                : size === "sm"
                  ? "shrink-0 px-3 text-xs"
                  : "shrink-0 px-4 text-body-sm",
              "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
              isSelected ? activeTabStyle : inactiveTabStyle,
              option.disabled
                ? "opacity-45 cursor-not-allowed"
                : "cursor-pointer",
              tabClassName,
            )}
          >
            {option.icon && (
              <span
                className="inline-flex shrink-0 items-center"
                aria-hidden="true"
              >
                {option.icon}
              </span>
            )}
            <span className={cn(fullWidth && "min-w-0 truncate")}>
              {option.label}
            </span>
            {option.badge}
          </button>
        );
      })}
    </div>
  );
}

export interface TabPanelProps extends React.HTMLAttributes<HTMLDivElement> {
  active: boolean;
  tabId?: string;
}

export function TabPanel({
  active,
  tabId,
  id,
  className,
  children,
  ...props
}: TabPanelProps) {
  const generatedId = React.useId();

  return (
    <div
      id={id ?? generatedId}
      role="tabpanel"
      aria-labelledby={tabId}
      hidden={!active}
      tabIndex={active ? 0 : undefined}
      className={cn(
        "focus-visible:outline-none",
        active && "motion-panel-swap",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
