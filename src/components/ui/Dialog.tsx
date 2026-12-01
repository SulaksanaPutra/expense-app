"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/cn";

export type DialogSize = "sm" | "md" | "lg";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  headerActions?: React.ReactNode;
  overlay?: React.ReactNode;
  size?: DialogSize;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  className?: string;
}

let openDialogCount = 0;
let previousHtmlOverflow: string | null = null;

function lockBackgroundScroll() {
  if (typeof document === "undefined") return;
  if (openDialogCount === 0) {
    previousHtmlOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";
  }
  openDialogCount += 1;
}

function unlockBackgroundScroll() {
  if (typeof document === "undefined") return;
  openDialogCount = Math.max(0, openDialogCount - 1);
  if (openDialogCount === 0) {
    document.documentElement.style.overflow = previousHtmlOverflow ?? "";
    previousHtmlOverflow = null;
  }
}

const SIZE_CLASSES: Record<DialogSize, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
};

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => {
      if (
        el.hasAttribute("hidden") ||
        el.closest("[hidden]") !== null ||
        el.getAttribute("aria-hidden") === "true" ||
        el.closest('[aria-hidden="true"]') !== null
      ) {
        return false;
      }
      if (
        typeof window !== "undefined" &&
        typeof window.getComputedStyle === "function"
      ) {
        let current: HTMLElement | null = el;
        while (current && current !== container) {
          const style = window.getComputedStyle(current);
          if (style.display === "none" || style.visibility === "hidden") {
            return false;
          }
          current = current.parentElement;
        }
      }
      return true;
    },
  );
}

export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  headerActions,
  overlay,
  size = "md",
  closeOnBackdropClick = true,
  closeOnEscape = true,
  showCloseButton = true,
  className,
}: DialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const contentInnerRef = React.useRef<HTMLDivElement>(null);
  const pointerDownTargetRef = React.useRef<EventTarget | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const [contentHeight, setContentHeight] = React.useState<number | undefined>(
    undefined,
  );
  const titleId = React.useId();
  const descriptionId = React.useId();
  const [rendered, setRendered] = React.useState(open);

  if (open && !rendered) {
    setRendered(true);
  }

  React.useEffect(() => {
    if (!open) return;
    lockBackgroundScroll();
    return () => {
      unlockBackgroundScroll();
    };
  }, [open]);

  React.useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open) {
      if (document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }

      if (typeof dialog.showModal === "function") {
        try {
          if (!dialog.open) dialog.showModal();
        } catch {
          dialog.setAttribute("open", "");
        }
      } else {
        dialog.setAttribute("open", "");
      }

      const autoFocused = dialog.querySelector<HTMLElement>(
        "[data-autofocus='true'], [autofocus]",
      );
      if (autoFocused) {
        autoFocused.focus();
      } else if (
        !document.activeElement ||
        !dialog.contains(document.activeElement)
      ) {
        const firstField = dialog.querySelector<HTMLElement>(
          'input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled])',
        );
        if (firstField) {
          firstField.focus();
        } else {
          const focusables = getFocusableElements(dialog);
          focusables[0]?.focus();
        }
      }
      return;
    }

    const supportsNativeModal = typeof dialog.showModal === "function";

    if (typeof dialog.close === "function") {
      try {
        if (dialog.open) dialog.close();
      } catch {
        dialog.removeAttribute("open");
      }
    } else {
      dialog.removeAttribute("open");
    }

    const prev = previousFocusRef.current;
    if (prev && prev.isConnected) {
      prev.focus();
    }
    previousFocusRef.current = null;

    if (!supportsNativeModal) {
      setRendered(false);
      return;
    }

    // Keep inner panel mounted briefly so the native <dialog> exit transition plays cleanly
    const timer = window.setTimeout(() => {
      setRendered(false);
      setContentHeight(undefined);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open]);

  React.useEffect(() => {
    if (!rendered || typeof ResizeObserver === "undefined") return;
    const innerEl = contentInnerRef.current;
    if (!innerEl) return;

    const updateHeight = () => {
      const next = Math.ceil(innerEl.getBoundingClientRect().height);
      if (next > 0) {
        setContentHeight((prev) => (prev === next ? prev : next));
      }
    };

    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(innerEl);
    return () => observer.disconnect();
  }, [rendered]);

  const handleCancel = (e: React.SyntheticEvent<HTMLDialogElement>) => {
    e.preventDefault();
    if (closeOnEscape) {
      onClose();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.key === "Escape") {
      if (!closeOnEscape) {
        e.preventDefault();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }

    if (e.key === "Tab" && dialogRef.current) {
      const focusables = getFocusableElements(dialogRef.current);
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];

      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDialogElement>) => {
    pointerDownTargetRef.current = e.target;
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDialogElement>) => {
    if (!closeOnBackdropClick) return;
    const startedOnBackdrop =
      pointerDownTargetRef.current === null ||
      pointerDownTargetRef.current === dialogRef.current;
    pointerDownTargetRef.current = null;

    if (e.target === dialogRef.current && startedOnBackdrop) {
      onClose();
    }
  };

  const closedByValue = closeOnBackdropClick
    ? "any"
    : closeOnEscape
      ? "closerequest"
      : "none";

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={handleCancel}
      onClose={() => {
        if (open) onClose();
      }}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      onClick={handleBackdropClick}
      {...({ closedby: closedByValue } as Record<string, string>)}
      className={cn(
        "fixed inset-0 m-auto max-h-none dialog-shell-width overflow-visible bg-transparent p-0 text-on-surface",
        SIZE_CLASSES[size],
      )}
    >
      {rendered && (
        <div
          className={cn(
            "flex dialog-panel-max-h w-full flex-col overflow-hidden rounded-card border border-hairline bg-canvas text-on-surface shadow-xl",
            className,
          )}
        >
          <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-divider-soft bg-canvas px-4 py-3 sm:px-6 sm:py-4">
            <div className="min-w-0">
              <h2
                id={titleId}
                className="font-display text-headline-md font-semibold leading-snug tracking-tight text-on-surface"
              >
                {title}
              </h2>
              {description && (
                <p
                  id={descriptionId}
                  className="mt-1 text-body-sm leading-relaxed text-outline"
                >
                  {description}
                </p>
              )}
            </div>
            {(headerActions || showCloseButton) && (
              <div className="flex shrink-0 items-center gap-1.5">
                {headerActions}
                {showCloseButton && (
                  <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close dialog"
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="dialog-body-scroll flex-1 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4">
            <div
              className="dialog-height-shell"
              style={contentHeight !== undefined ? { height: contentHeight } : undefined}
            >
              <div ref={contentInnerRef}>{children}</div>
            </div>
          </div>

          {footer && (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 border-t border-divider-soft bg-canvas px-4 py-3 sm:px-6 sm:py-4">
              {footer}
            </div>
          )}
        </div>
      )}
      {rendered && overlay}
    </dialog>
  );
}

/**
 * Keeps a modal's last non-null target/key alive during its exit animation
 * so `<Dialog>` stays mounted and plays its smooth close transition cleanly.
 */
export function useRetainedModalValue<T>(value: T | null): T | null {
  const [retained, setRetained] = React.useState<T | null>(value);
  if (value !== null && value !== retained) {
    setRetained(value);
  }
  React.useEffect(() => {
    if (value !== null) return;
    const timer = window.setTimeout(() => {
      setRetained(null);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [value]);
  return value ?? retained;
}

/**
 * Generates a fresh React key only when `open` transitions from `false -> true`,
 * keeping the same key across `true -> false` so `<Dialog>` plays its exit animation.
 */
export function useModalInstanceKey(open: boolean, baseKey: string): string {
  const [state, setState] = React.useState({
    prevOpen: open,
    epoch: 0,
    key: `${baseKey}-0`,
  });
  if (open !== state.prevOpen) {
    if (open) {
      const nextEpoch = state.epoch + 1;
      setState({
        prevOpen: true,
        epoch: nextEpoch,
        key: `${baseKey}-${nextEpoch}`,
      });
    } else {
      setState({ ...state, prevOpen: false });
    }
  }
  return state.key;
}

export const Modal = Dialog;
