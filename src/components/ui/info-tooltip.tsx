"use client";

import * as React from "react";
import { createPortal } from "react-dom";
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
  const [portalTarget, setPortalTarget] = React.useState<HTMLElement | null>(
    null,
  );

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

  const openTooltip = React.useCallback(
    (reason: "hover" | "focus" | "click") => {
      clearCloseTimer();
      openReasonRef.current = reason;
      if (typeof document !== "undefined") {
        setPortalTarget(buttonRef.current?.closest("dialog") ?? document.body);
      }
      setOpen(true);
    },
    [clearCloseTimer],
  );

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
    const tooltipWidth = tooltipEl.offsetWidth || tooltipRect.width;
    const tooltipHeight = tooltipEl.offsetHeight || tooltipRect.height;

    if (
      (buttonRect.width === 0 && buttonRect.height === 0) ||
      (tooltipWidth === 0 && tooltipHeight === 0)
    ) {
      return;
    }

    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;

    let preferredSide = side;
    if (
      side === "top" &&
      buttonRect.top - tooltipHeight - TRIGGER_GAP < VIEWPORT_PADDING &&
      viewportHeight - buttonRect.bottom - TRIGGER_GAP >= tooltipHeight
    ) {
      preferredSide = "bottom";
    } else if (
      side === "bottom" &&
      buttonRect.bottom + tooltipHeight + TRIGGER_GAP >
        viewportHeight - VIEWPORT_PADDING &&
      buttonRect.top - TRIGGER_GAP >= tooltipHeight
    ) {
      preferredSide = "top";
    }

    const rawTop =
      preferredSide === "top"
        ? buttonRect.top - tooltipHeight - TRIGGER_GAP
        : buttonRect.bottom + TRIGGER_GAP;
    const top = Math.max(
      VIEWPORT_PADDING,
      Math.min(rawTop, viewportHeight - tooltipHeight - VIEWPORT_PADDING),
    );

    let rawLeft: number;
    if (align === "start") {
      rawLeft = buttonRect.left;
    } else if (align === "end") {
      rawLeft = buttonRect.right - tooltipWidth;
    } else {
      rawLeft = buttonRect.left + buttonRect.width / 2 - tooltipWidth / 2;
    }
    const left = Math.max(
      VIEWPORT_PADDING,
      Math.min(rawLeft, viewportWidth - tooltipWidth - VIEWPORT_PADDING),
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
        if (!(event.target instanceof Node)) return;
        if (
          wrapperRef.current?.contains(event.target) ||
          tooltipRef.current?.contains(event.target)
        ) {
          return;
        }
        closeTooltip();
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
      openTooltip("hover");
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
      openTooltip("focus");
    }
  };

  const handleBlur = (event: React.FocusEvent<HTMLButtonElement>) => {
    const nextFocusTarget = event.relatedTarget;
    if (
      nextFocusTarget instanceof Node &&
      (wrapperRef.current?.contains(nextFocusTarget) ||
        tooltipRef.current?.contains(nextFocusTarget))
    ) {
      return;
    }
    closeTooltip();
  };

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.stopPropagation();
    clearCloseTimer();

    if (!open) {
      openTooltip("click");
      return;
    }

    if (openReasonRef.current === "click") {
      closeTooltip();
      return;
    }

    openReasonRef.current = "click";
  };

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
        className="inline-flex h-11 w-11 items-center justify-center rounded-full text-on-surface-variant sm:h-8 sm:w-8 transition-colors hover:text-primary focus-visible:text-primary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary-focus"
      >
        <Info className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
      </button>

      {open && portalTarget
        ? createPortal(
            <div
              ref={tooltipRefCallback}
              id={tooltipId}
              role="tooltip"
              onMouseEnter={handleMouseEnter}
              onMouseLeave={handleMouseLeave}
              className={cn(
                "motion-popover-in pointer-events-auto tooltip-layer w-max max-w-60 sm:max-w-64",
                "rounded-panel border border-hairline bg-canvas px-3 py-2",
                "text-left text-xs leading-normal font-normal normal-case tracking-normal text-on-surface",
                "surface-popover-shadow",
                "fixed top-0 left-0",
              )}
            >
              {content}
            </div>,
            portalTarget,
          )
        : null}
    </span>
  );
}
