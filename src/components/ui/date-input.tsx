"use client";

import { formatUtcDate } from "@/utils/date";
import * as React from "react";
import { Calendar } from "lucide-react";
import { cn } from "@/utils/cn";
import { DateInputCalendarPopover } from "./date-input-popover";
import { computeFloatingMenuPosition } from "./utils/select-utils";

export interface DateInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "value" | "onChange"
> {
  label?: string;
  error?: string;
  hint?: string;
  value: string;
  onChange: (isoDate: string) => void;
  containerClassName?: string;
}

function parseIsoDate(iso: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month ||
    d.getDate() !== day
  ) {
    return null;
  }
  return d;
}

function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export const DateInput = React.forwardRef<HTMLInputElement, DateInputProps>(
  function DateInput(
    {
      label,
      error,
      hint,
      value,
      onChange,
      id,
      className,
      containerClassName,
      disabled,
      required,
      min,
      max,
      ...props
    },
    ref,
  ) {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;
    const popoverId = `${inputId}-calendar`;

    const containerRef = React.useRef<HTMLDivElement>(null);
    const popoverRef = React.useRef<HTMLDivElement>(null);
    const triggerRef = React.useRef<HTMLButtonElement>(null);
    const [open, setOpen] = React.useState(false);
    const [popoverStyle, setPopoverStyle] =
      React.useState<React.CSSProperties | null>(null);
    const [portalTarget, setPortalTarget] = React.useState<Element | null>(
      null,
    );
    const [shaking, setShaking] = React.useState(false);
    const [prevError, setPrevError] = React.useState<string | undefined>(error);

    const computePopoverPosition =
      React.useCallback((): React.CSSProperties | null => {
        const pos = computeFloatingMenuPosition(triggerRef.current, {
          placement: "bottom",
          minWidth: 288,
          minSpaceBelow: 320,
          zIndex: 60,
          offset: 8,
        });
        if (!pos || typeof window === "undefined") return pos;
        const viewportWidth = window.innerWidth || 1280;
        const vv = window.visualViewport;
        const viewportHeight = vv?.height ?? window.innerHeight ?? 800;
        const viewportTop = vv?.offsetTop ?? 0;
        const viewportBottom = viewportTop + viewportHeight;
        const maxViewportWidth = Math.max(240, viewportWidth - 16);
        const desiredWidth =
          typeof pos.width === "number"
            ? Math.min(pos.width, maxViewportWidth)
            : Math.min(288, maxViewportWidth);
        const clampedLeft = Math.min(
          typeof pos.left === "number" ? Math.max(8, pos.left) : 8,
          Math.max(8, viewportWidth - desiredWidth - 8),
        );
        const maxHeight =
          typeof pos.top === "number"
            ? Math.max(72, viewportBottom - pos.top - 8)
            : typeof pos.bottom === "number"
              ? Math.max(72, (window.innerHeight || viewportHeight) - pos.bottom - viewportTop - 8)
              : Math.max(72, viewportHeight - 16);
        return {
          ...pos,
          width: desiredWidth,
          maxWidth: maxViewportWidth,
          maxHeight,
          left: clampedLeft,
        };
      }, []);

    const closePopover = React.useCallback((restoreFocus = false) => {
      setOpen(false);
      setPopoverStyle(null);
      setPortalTarget(null);
      if (restoreFocus) {
        triggerRef.current?.focus();
      }
    }, []);

    if (prevError !== error) {
      const hadError = Boolean(prevError);
      const hasError = Boolean(error);
      setPrevError(error);
      if (!hadError && hasError) {
        setShaking(true);
      } else if (!hasError) {
        setShaking(false);
      }
    }

    const parsedValue = React.useMemo(() => parseIsoDate(value), [value]);
    const todayIso = React.useMemo(() => toIsoDate(new Date()), []);

    const [viewMonth, setViewMonth] = React.useState<{
      year: number;
      month: number;
    }>(() => {
      const base = parsedValue ?? new Date();
      return { year: base.getFullYear(), month: base.getMonth() };
    });
    const [prevValue, setPrevValue] = React.useState(value);

    if (prevValue !== value) {
      setPrevValue(value);
      if (parsedValue) {
        const nextYear = parsedValue.getFullYear();
        const nextMonth = parsedValue.getMonth();
        if (viewMonth.year !== nextYear || viewMonth.month !== nextMonth) {
          setViewMonth({ year: nextYear, month: nextMonth });
        }
      }
    }

    const containerRefCallback = React.useCallback(
      (node: HTMLDivElement | null) => {
        containerRef.current = node;
        if (!node || !open) return;
        const handleOutside = (e: MouseEvent) => {
          const target = e.target as Node;
          const inContainer = containerRef.current?.contains(target) ?? false;
          const inPopover = popoverRef.current?.contains(target) ?? false;
          if (!inContainer && !inPopover) {
            closePopover(false);
          }
        };
        const handleEsc = (e: KeyboardEvent) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            closePopover(true);
          }
        };
        let rafId: number | null = null;
        const handleReposition = () => {
          if (rafId !== null) return;
          rafId = window.requestAnimationFrame(() => {
            rafId = null;
            setPopoverStyle(computePopoverPosition());
          });
        };
        document.addEventListener("mousedown", handleOutside);
        document.addEventListener("keydown", handleEsc);
        window.addEventListener("scroll", handleReposition, true);
        window.addEventListener("resize", handleReposition);
        return () => {
          if (rafId !== null) {
            window.cancelAnimationFrame(rafId);
          }
          document.removeEventListener("mousedown", handleOutside);
          document.removeEventListener("keydown", handleEsc);
          window.removeEventListener("scroll", handleReposition, true);
          window.removeEventListener("resize", handleReposition);
        };
      },
      [closePopover, computePopoverPosition, open],
    );

    const describedBy = [error ? errorId : null, hint ? hintId : null]
      .filter(Boolean)
      .join(" ");

    const monthLabel = React.useMemo(() => {
      return formatUtcDate(
        new Date(Date.UTC(viewMonth.year, viewMonth.month, 1)),
        { month: "long", year: "numeric" },
      );
    }, [viewMonth.year, viewMonth.month]);

    const calendarDays = React.useMemo(() => {
      const firstOfMonth = new Date(viewMonth.year, viewMonth.month, 1);
      const startDay = firstOfMonth.getDay();
      const daysInMonth = new Date(
        viewMonth.year,
        viewMonth.month + 1,
        0,
      ).getDate();
      const cells: Array<{ iso: string; day: number } | null> = [];
      for (let i = 0; i < startDay; i += 1) cells.push(null);
      for (let day = 1; day <= daysInMonth; day += 1) {
        cells.push({
          iso: toIsoDate(new Date(viewMonth.year, viewMonth.month, day)),
          day,
        });
      }
      return cells;
    }, [viewMonth.year, viewMonth.month]);

    const shiftMonth = (delta: number) => {
      setViewMonth((prev) => {
        const next = new Date(prev.year, prev.month + delta, 1);
        return { year: next.getFullYear(), month: next.getMonth() };
      });
    };

    const isDateDisabled = (iso: string) => {
      if (typeof min === "string" && min && iso < min) return true;
      if (typeof max === "string" && max && iso > max) return true;
      return false;
    };

    return (
      <div
        ref={containerRefCallback}
        className={cn("relative flex flex-col gap-1.5", containerClassName)}
      >
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-semibold tracking-wide text-on-surface-variant"
          >
            {label}
            {required && (
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}

        <div
          onAnimationEnd={() => setShaking(false)}
          className={cn(
            "flex h-11 items-center gap-2 rounded-pill border bg-canvas px-4 motion-transition-field",
            error
              ? "border-danger field-focus-ring-error"
              : "border-hairline field-focus-ring",
            disabled &&
              "cursor-not-allowed bg-surface-container-low opacity-65",
            shaking && "motion-input-shake",
          )}
        >
          <input
            ref={ref}
            id={inputId}
            type="date"
            value={value}
            min={min}
            max={max}
            disabled={disabled}
            required={required}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={describedBy || undefined}
            onChange={(e) => onChange(e.target.value)}
            className={cn(
              "w-full min-w-0 bg-transparent text-sm text-on-surface tabular-nums focus:outline-none disabled:cursor-not-allowed",
              "date-input-native",
              className,
            )}
            {...props}
          />
          <button
            ref={triggerRef}
            id={`${inputId}-calendar-trigger`}
            type="button"
            disabled={disabled}
            aria-label={label ? `Open calendar for ${label}` : "Open calendar"}
            aria-expanded={open}
            aria-controls={open ? popoverId : undefined}
            onClick={() => {
              if (disabled) return;
              if (open) {
                closePopover(false);
                return;
              }
              const pos = computePopoverPosition();
              setPopoverStyle(pos);
              if (pos && typeof document !== "undefined") {
                setPortalTarget(
                  triggerRef.current?.closest("dialog") ?? document.body,
                );
              } else {
                setPortalTarget(null);
              }
              setOpen(true);
            }}
            className={cn(
              "inline-flex h-11 w-11 sm:h-8 sm:w-8 shrink-0 items-center justify-center rounded-full text-outline transition-colors",
              "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
              disabled
                ? "cursor-not-allowed opacity-50"
                : "cursor-pointer hover:bg-surface-container-low hover:text-on-surface",
            )}
          >
            <Calendar className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {open && !disabled && (
          <DateInputCalendarPopover
            popoverRef={popoverRef}
            popoverId={popoverId}
            inputId={inputId}
            label={label}
            value={value}
            todayIso={todayIso}
            monthLabel={monthLabel}
            calendarDays={calendarDays}
            popoverStyle={popoverStyle}
            portalTarget={portalTarget}
            isDateDisabled={isDateDisabled}
            onShiftMonth={shiftMonth}
            onSelectDate={(iso) => {
              onChange(iso);
              closePopover(true);
            }}
            onClose={() => closePopover(true)}
          />
        )}

        {hint && !error && (
          <p id={hintId} className="text-xs text-outline">
            {hint}
          </p>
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
  },
);
