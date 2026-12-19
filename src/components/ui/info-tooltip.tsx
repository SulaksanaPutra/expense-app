"use client";

import * as React from "react";
import { Info } from "lucide-react";
import { cn } from "@/utils/cn";

export interface InfoTooltipProps {
  content: React.ReactNode;
  label?: string;
  side?: "top" | "bottom";
  align?: "center" | "start" | "end";
  className?: string;
}

const VIEWPORT_PADDING = 10;
const TRIGGER_GAP = 8;
const HOVER_CLOSE_DELAY_MS = 90;

export function InfoTooltip({
  content,
  label = "More information",
  side = "top",
  align = "center",
  className,
}: InfoTooltipProps) {
  const [open, setOpen] = React.useState(false);

  const tooltipId = React.useId();
  const wrapperRef = React.useRef<HTMLSpanElement>(null);
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const tooltipRef = React.useRef<HTMLDivElement>(null);
  const closeTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const openReasonRef = React.useRef<"hover" | "focus" | "click" | null>(null);

  const clearCloseTimer = React.useCallback(() => {
    if (closeTimerRef.current !== null) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closeTooltip = React.useCallback(() => {
    clearCloseTimer();
    openReasonRef.current = null;
    setOpen(false);
  }, [clearCloseTimer]);

  const wrapperRefCallback = React.useCallback(
    (node: HTMLSpanElement | null) => {
      wrapperRef.current = node;
      if (!node) return;
      return () => {
        clearCloseTimer();
        wrapperRef.current = null;
      };
    },
    [clearCloseTimer],
  );

  const computePosition = React.useCallback(() => {
    const buttonEl = buttonRef.current;
    const tooltipEl = tooltipRef.current;
    if (!buttonEl || !tooltipEl) return;

    const buttonRect = buttonEl.getBoundingClientRect();
    const tooltipRect = tooltipEl.getBoundingClientRect();

    if (
      (buttonRect.width === 0 && buttonRect.height === 0) ||
      (tooltipRect.width === 0 && tooltipRect.height === 0)
    ) {
      return;
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let preferredSide = side;
    if (
      side === "top" &&
      buttonRect.top - tooltipRect.height - TRIGGER_GAP < VIEWPORT_PADDING &&
      viewportHeight - buttonRect.bottom - TRIGGER_GAP >= tooltipRect.height
    ) {
      preferredSide = "bottom";
    } else if (
      side === "bottom" &&
      buttonRect.bottom + tooltipRect.height + TRIGGER_GAP >
        viewportHeight - VIEWPORT_PADDING &&
      buttonRect.top - TRIGGER_GAP >= tooltipRect.height
    ) {
      preferredSide = "top";
    }

    const rawTop =
      preferredSide === "top"
        ? buttonRect.top - tooltipRect.height - TRIGGER_GAP
        : buttonRect.bottom + TRIGGER_GAP;
    const top = Math.max(
      VIEWPORT_PADDING,
      Math.min(rawTop, viewportHeight - tooltipRect.height - VIEWPORT_PADDING),
    );

    let rawLeft: number;
    if (align === "start") {
      rawLeft = buttonRect.left;
    } else if (align === "end") {
      rawLeft = buttonRect.right - tooltipRect.width;
    } else {
      rawLeft = buttonRect.left + buttonRect.width / 2 - tooltipRect.width / 2;
    }
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(rawLeft, viewportWidth - tooltipRect.width - VIEWPORT_PADDING),
    );

    tooltipEl.style.position = "fixed";
    tooltipEl.style.top = `${top}px`;
    tooltipEl.style.left = `${left}px`;
    tooltipEl.style.bottom = "auto";
    tooltipEl.style.right = "auto";
    tooltipEl.style.transform = "none";
    tooltipEl.style.margin = "0";
  }, [side, align]);

  const tooltipRefCallback = React.useCallback(
    (node: HTMLDivElement | null) => {
      tooltipRef.current = node;
      if (!node) return;

      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          closeTooltip();
        }
      };

      const handlePointerDownOutside = (event: MouseEvent | TouchEvent) => {
        if (
          wrapperRef.current &&
          event.target instanceof Node &&
          !wrapperRef.current.contains(event.target)
        ) {
          closeTooltip();
        }
      };

      computePosition();
      let rafId: number | null = null;
      const schedulePosition = () => {
        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          computePosition();
        });
      };

      document.addEventListener("keydown", handleKeyDown);
      document.addEventListener("mousedown", handlePointerDownOutside);
      document.addEventListener("touchstart", handlePointerDownOutside);
      window.addEventListener("scroll", schedulePosition, true);
      window.addEventListener("resize", schedulePosition);

      return () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
        }
        document.removeEventListener("keydown", handleKeyDown);
        document.removeEventListener("mousedown", handlePointerDownOutside);
        document.removeEventListener("touchstart", handlePointerDownOutside);
        window.removeEventListener("scroll", schedulePosition, true);
        window.removeEventListener("resize", schedulePosition);
        tooltipRef.current = null;
      };
    },
    [closeTooltip, computePosition],
  );

  const handleMouseEnter = () => {
    clearCloseTimer();
    if (!open) {
      openReasonRef.current = "hover";
      setOpen(true);
    }
  };

  const handleMouseLeave = () => {
    if (openReasonRef.current === "click") return;
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      openReasonRef.current = null;
      setOpen(false);
    }, HOVER_CLOSE_DELAY_MS);
  };

  const handleFocus = () => {
    clearCloseTimer();
    if (!open) {
      openReasonRef.current = "focus";
      setOpen(true);
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLButtonElement>) => {
    const nextFocusTarget = event.relatedTarget;
    if (
      nextFocusTarget instanceof Node &&
      wrapperRef.current?.contains(nextFocusTarget)
    ) {
      return;
    }
    closeTooltip();
  };

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    clearCloseTimer();

    if (!open) {
      openReasonRef.current = "click";
      setOpen(true);
      return;
    }

    if (openReasonRef.current === "click") {
      closeTooltip();
      return;
    }

    openReasonRef.current = "click";
  };

  const fallbackSideClasses =
    side === "top" ? "bottom-full mb-2" : "top-full mt-2";
  const fallbackAlignClasses =
    align === "start"
      ? "left-0"
      : align === "end"
        ? "right-0"
        : "left-1/2 -translate-x-1/2";

  return (
    <span
      ref={wrapperRefCallback}
      className={cn("relative inline-flex items-center", className)}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
    >
      <button
        ref={buttonRef}
        id={`${tooltipId}-trigger`}
        type="button"
        aria-label={label}
        aria-describedby={open ? tooltipId : undefined}
        aria-expanded={open}
        onClick={handleClick}
        onFocus={handleFocus}
        onBlur={handleBlur}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-outline transition-colors hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-focus"
      >
        <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>

      {open && (
        <div
          ref={tooltipRefCallback}
          id={tooltipId}
          role="tooltip"
          className={cn(
            "motion-popover-in pointer-events-auto tooltip-layer w-max max-w-60 sm:max-w-64",
            "rounded-panel border border-hairline bg-canvas px-3 py-2",
            "text-left text-xs leading-normal font-normal normal-case tracking-normal text-on-surface",
            "surface-popover-shadow",
            "absolute",
            fallbackSideClasses,
            fallbackAlignClasses,
          )}
        >
          {content}
        </div>
      )}
    </span>
  );
}
