"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/utils/cn";
import { computeFloatingMenuPosition } from "./utils/select-utils";

export interface DateInputProps
  extends Omit<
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

const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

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
    const prevErrorRef = React.useRef<string | undefined>(error);

    const computePopoverPosition = React.useCallback(():
      | React.CSSProperties
      | null => {
      const pos = computeFloatingMenuPosition(triggerRef.current, {
        placement: "bottom",
        minWidth: 288,
        minSpaceBelow: 320,
        zIndex: 60,
        offset: 8,
      });
      if (!pos || typeof window === "undefined") return pos;
      const viewportWidth = window.innerWidth || 1280;
      const viewportHeight = window.innerHeight || 800;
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
          ? Math.max(200, viewportHeight - pos.top - 8)
          : typeof pos.bottom === "number"
            ? Math.max(200, viewportHeight - pos.bottom - 8)
            : viewportHeight - 16;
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

    React.useEffect(() => {
      const hadError = Boolean(prevErrorRef.current);
      const hasError = Boolean(error);
      prevErrorRef.current = error;
      if (!hadError && hasError) {
        setShaking(true);
      } else if (!hasError) {
        setShaking(false);
      }
    }, [error]);

    const parsedValue = React.useMemo(() => parseIsoDate(value), [value]);
    const todayIso = React.useMemo(() => toIsoDate(new Date()), []);

    const [viewMonth, setViewMonth] = React.useState<{
      year: number;
      month: number;
    }>(() => {
      const base = parsedValue ?? new Date();
      return { year: base.getFullYear(), month: base.getMonth() };
    });

    React.useEffect(() => {
      if (parsedValue) {
        setViewMonth({
          year: parsedValue.getFullYear(),
          month: parsedValue.getMonth(),
        });
      }
    }, [parsedValue]);

    React.useEffect(() => {
      if (!open) return;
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
    }, [closePopover, computePopoverPosition, open]);

    const describedBy = [error ? errorId : null, hint ? hintId : null]
      .filter(Boolean)
      .join(" ");

    const monthLabel = React.useMemo(() => {
      return new Intl.DateTimeFormat("en-US", {
        month: "long",
        year: "numeric",
      }).format(new Date(viewMonth.year, viewMonth.month, 1));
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
        ref={containerRef}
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
            disabled && "cursor-not-allowed bg-surface-container-low opacity-65",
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
              "[&::-webkit-calendar-picker-indicator]:pointer-events-none [&::-webkit-calendar-picker-indicator]:hidden",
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
              "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-outline transition-colors",
              "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
              disabled
                ? "cursor-not-allowed opacity-50"
                : "cursor-pointer hover:bg-surface-container-low hover:text-on-surface",
            )}
          >
            <Calendar className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {open && !disabled && (() => {
          const popoverElement = (
          <div
            ref={popoverRef}
            id={popoverId}
            role="dialog"
            aria-label={label ? `${label} calendar` : "Calendar date picker"}
            style={popoverStyle ?? undefined}
            className={cn(
              "motion-popover-in overflow-y-auto rounded-card border border-hairline bg-canvas p-3.5 shadow-xl",
              popoverStyle
                ? "z-60"
                : "absolute right-0 top-full z-50 mt-2 w-72",
            )}
          >
            <div className="mb-3 flex items-center justify-between gap-2">
              <button
                id={`${inputId}-prev-month`}
                type="button"
                aria-label="Previous month"
                onClick={() => shiftMonth(-1)}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-outline transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
              >
                <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              </button>
              <span className="text-body-sm font-semibold text-on-surface">
                {monthLabel}
              </span>
              <button
                id={`${inputId}-next-month`}
                type="button"
                aria-label="Next month"
                onClick={() => shiftMonth(1)}
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-outline transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
              >
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mb-1.5 grid grid-cols-7 text-center">
              {WEEKDAY_LABELS.map((dayName) => (
                <span
                  key={dayName}
                  className="py-1 text-label-sm font-semibold text-outline"
                >
                  {dayName}
                </span>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-0.5">
              {calendarDays.map((cell, idx) => {
                if (!cell) {
                  return <span key={`empty-${idx}`} className="h-8 w-8" />;
                }
                const isSelected = cell.iso === value;
                const isToday = cell.iso === todayIso;
                const cellDisabled = isDateDisabled(cell.iso);
                return (
                  <button
                    key={cell.iso}
                    id={`${inputId}-day-${cell.iso}`}
                    type="button"
                    disabled={cellDisabled}
                    aria-label={cell.iso}
                    aria-pressed={isSelected}
                    onClick={() => {
                      onChange(cell.iso);
                      closePopover(true);
                    }}
                    className={cn(
                      "inline-flex h-8 w-8 items-center justify-center rounded-full text-xs font-medium tabular-nums transition-colors",
                      "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
                      isSelected
                        ? "bg-primary font-semibold text-on-primary"
                        : isToday
                          ? "border border-primary/40 bg-primary/10 font-semibold text-primary hover:bg-primary/20"
                          : "text-on-surface hover:bg-surface-container-low",
                      cellDisabled
                        ? "cursor-not-allowed opacity-35"
                        : "cursor-pointer",
                    )}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-divider-soft pt-2.5">
              <button
                id={`${inputId}-today-btn`}
                type="button"
                disabled={isDateDisabled(todayIso)}
                aria-label="Select today"
                onClick={() => {
                  onChange(todayIso);
                  closePopover(true);
                }}
                className="cursor-pointer rounded-pill px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
              >
                Today
              </button>
              <button
                id={`${inputId}-close-calendar`}
                type="button"
                aria-label="Close calendar"
                onClick={() => closePopover(true)}
                className="cursor-pointer rounded-pill px-2.5 py-1 text-xs font-medium text-outline hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
              >
                Close
              </button>
            </div>
          </div>
          );
          return portalTarget && popoverStyle
            ? createPortal(popoverElement, portalTarget)
            : popoverElement;
        })()}

        {hint && !error && (
          <p id={hintId} className="text-xs text-outline">
            {hint}
          </p>
        )}
        {error && (
          <p id={errorId} role="alert" className="text-xs font-medium text-danger">
            {error}
          </p>
        )}
      </div>
    );
  },
);
