"use client";

import * as React from "react";
import { Minus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/close-button";
import { cn } from "@/utils/cn";

export const FLOATING_PANEL_ANCHOR_CLASS =
  "fixed bottom-20 right-3 lg:bottom-6 lg:right-6 z-40 flex flex-col items-end gap-3";

export interface FloatingPanelProps {
  open: boolean;
  onClose: () => void;
  onMinimize?: () => void;
  title: string;
  subtitle?: string;
  headerBadge?: React.ReactNode;
  headerIcon?: React.ReactNode;
  footer?: React.ReactNode;
  ariaLabel?: string;
  id?: string;
  testId?: string;
  className?: string;
  scrollBody?: boolean;
  children: React.ReactNode;
}

export function FloatingPanel({
  open,
  onClose,
  onMinimize,
  title,
  subtitle,
  headerBadge,
  headerIcon,
  footer,
  ariaLabel,
  id,
  testId,
  className,
  scrollBody = true,
  children,
}: FloatingPanelProps) {
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const panelRefCallback = React.useCallback(
    (node: HTMLElement | null) => {
      if (!node) return;
      if (document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }
      if (!node.contains(document.activeElement)) {
        const firstFocusable = node.querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
        );
        (firstFocusable ?? node).focus();
      }
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        (onMinimize ?? onClose)();
      };
      window.addEventListener("keydown", handleKeyDown);
      return () => {
        window.removeEventListener("keydown", handleKeyDown);
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (prev && prev.isConnected) {
          prev.focus();
        }
      };
    },
    [onClose, onMinimize],
  );

  if (!open) return null;

  const resolvedTestId = testId ?? "floating-panel";

  return (
    <section
      ref={panelRefCallback}
      role="dialog"
      aria-modal="false"
      aria-label={ariaLabel ?? title}
      tabIndex={-1}
      id={id}
      data-testid={resolvedTestId}
      className={cn(
        "bg-surface-container-lowest border border-hairline rounded-card floating-panel-width floating-panel-shadow overflow-hidden flex flex-col motion-popover-in",
        className,
      )}
    >
      <header className="shrink-0 px-4 py-3.5 border-b border-hairline bg-canvas flex items-center justify-between gap-3">
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          {headerIcon ? (
            <span
              className="inline-flex shrink-0 items-center justify-center"
              aria-hidden="true"
            >
              {headerIcon}
            </span>
          ) : null}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 min-w-0">
              <h2 className="truncate text-headline-sm text-ink">{title}</h2>
              {headerBadge ? (
                <span className="shrink-0">{headerBadge}</span>
              ) : null}
            </div>
            {subtitle ? (
              <p className="truncate text-body-sm text-ink-muted-48">
                {subtitle}
              </p>
            ) : null}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {onMinimize ? (
            <Button
              id={id ? `${id}-minimize-btn` : undefined}
              data-testid={`${resolvedTestId}-minimize-btn`}
              variant="icon-circle"
              size="sm"
              onClick={onMinimize}
              aria-label="Minimize panel"
              className="h-11 w-11 sm:h-9 sm:w-9 border-transparent bg-transparent text-on-surface-variant hover:text-on-surface"
            >
              <Minus className="h-4 w-4 shrink-0" aria-hidden="true" />
            </Button>
          ) : null}
          <CloseButton
            id={id ? `${id}-close-btn` : `${resolvedTestId}-close-btn`}
            data-testid={`${resolvedTestId}-close-btn`}
            onClick={onClose}
            ariaLabel="Close panel"
          />
        </div>
      </header>

      <div
        data-testid={`${resolvedTestId}-body`}
        className={cn(
          "flex min-h-0 flex-1 flex-col floating-panel-body-max-h",
          scrollBody
            ? "overflow-y-auto overscroll-contain scroll-pt-4 scroll-pb-4"
            : "overflow-hidden",
        )}
      >
        {children}
      </div>

      {footer ? (
        <div
          data-testid={`${resolvedTestId}-footer`}
          className="shrink-0 border-t border-hairline bg-canvas px-4 pt-3 pb-safe-footer sm:py-3"
        >
          {footer}
        </div>
      ) : null}
    </section>
  );
}
