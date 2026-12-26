"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/utils/cn";

const WEEKDAY_LABELS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

export interface DateInputCalendarPopoverProps {
  popoverRef: React.RefObject<HTMLDivElement | null>;
  popoverId: string;
  inputId: string;
  label?: string;
  value: string;
  todayIso: string;
  monthLabel: string;
  calendarDays: Array<{ iso: string; day: number } | null>;
  popoverStyle: React.CSSProperties | null;
  portalTarget: Element | null;
  isDateDisabled: (iso: string) => boolean;
  onShiftMonth: (delta: number) => void;
  onSelectDate: (iso: string) => void;
  onClose: () => void;
}

export function DateInputCalendarPopover({
  popoverRef,
  popoverId,
  inputId,
  label,
  value,
  todayIso,
  monthLabel,
  calendarDays,
  popoverStyle,
  portalTarget,
  isDateDisabled,
  onShiftMonth,
  onSelectDate,
  onClose,
}: DateInputCalendarPopoverProps) {
  const popoverElement = (
    <div
      ref={popoverRef}
      id={popoverId}
      role="dialog"
      aria-label={label ? `${label} calendar` : "Calendar date picker"}
      style={popoverStyle ?? undefined}
      className={cn(
        "motion-popover-in overflow-y-auto rounded-card border border-hairline bg-canvas p-3.5 shadow-xl",
        popoverStyle ? "z-60 inspect-banner-max-w max-w-full" : "absolute right-0 top-full z-50 mt-2 w-72 inspect-banner-max-w max-w-full",
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <button
          id={`${inputId}-prev-month`}
          type="button"
          aria-label="Previous month"
          onClick={() => onShiftMonth(-1)}
          className="inline-flex h-11 w-11 sm:h-8 sm:w-8 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-outline transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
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
          onClick={() => onShiftMonth(1)}
          className="inline-flex h-11 w-11 sm:h-8 sm:w-8 cursor-pointer items-center justify-center rounded-full border border-hairline bg-canvas text-outline transition-colors hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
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
            return <span key={`empty-${idx}`} className="h-9 w-9" />;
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
              onClick={() => onSelectDate(cell.iso)}
              className={cn(
                "inline-flex h-9 w-9 items-center justify-center rounded-full text-xs font-medium tabular-nums transition-colors",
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
          onClick={() => onSelectDate(todayIso)}
          className="cursor-pointer rounded-pill px-2.5 py-1 text-xs font-semibold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45"
        >
          Today
        </button>
        <button
          id={`${inputId}-close-calendar`}
          type="button"
          aria-label="Close calendar"
          onClick={onClose}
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
}
