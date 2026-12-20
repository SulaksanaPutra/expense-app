"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";
import { getFocusableElements } from "@/utils/focus";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  ariaDescribedBy?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  headerActions?: React.ReactNode;
  overlay?: React.ReactNode;
  size?: "sm" | "md" | "lg" | "xl" | "wide";
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  bare?: boolean;
  id?: string;
  className?: string;
  bodyClassName?: string;
  "aria-label"?: string;
  "data-testid"?: string;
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

const SIZE_CLASSES: Record<NonNullable<DialogProps["size"]>, string> = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-2xl",
  xl: "max-w-300",
  wide: "max-w-300",
};

export function Dialog({
  open,
  onClose,
  title,
  description,
  ariaDescribedBy,
  children,
  footer,
  headerActions,
  overlay,
  size = "md",
  closeOnBackdropClick = true,
  closeOnEscape = true,
  showCloseButton = true,
  bare = false,
  id,
  className,
  bodyClassName,
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}: DialogProps) {
  const dialogRef = React.useRef<HTMLDialogElement>(null);
  const pointerDownTargetRef = React.useRef<EventTarget | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const [rendered, setRendered] = React.useState(open);

  if (open && !rendered) {
    setRendered(true);
  }

  const dialogRefCallback = React.useCallback(
    (dialog: HTMLDialogElement | null) => {
      dialogRef.current = dialog;
      if (!dialog) return;

      if (open) {
        lockBackgroundScroll();

        if (document.activeElement instanceof HTMLElement) {
          previousFocusRef.current = document.activeElement;
        }

        if (typeof dialog.showModal === "function") {
          try {
            if (!dialog.open) dialog.showModal();
          } catch (err) {
            console.warn(
              "[Dialog] showModal failed, falling back to open attribute:",
              err,
            );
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

        return () => {
          unlockBackgroundScroll();
        };
      }

      if (!rendered && !dialog.open && !previousFocusRef.current) return;

      const supportsNativeModal = typeof dialog.showModal === "function";

      if (typeof dialog.close === "function") {
        try {
          if (dialog.open) dialog.close();
        } catch (err) {
          console.warn("[Dialog] close failed, removing open attribute:", err);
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

      const timer = window.setTimeout(() => {
        setRendered(false);
      }, 180);
      return () => window.clearTimeout(timer);
    },
    [open, rendered],
  );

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
    const isBackdropEl = (target: EventTarget | null): boolean =>
      target === dialogRef.current ||
      (target instanceof HTMLElement && target.dataset.dialogBackdrop === "true");
    const startedOnBackdrop =
      pointerDownTargetRef.current === null ||
      isBackdropEl(pointerDownTargetRef.current);
    pointerDownTargetRef.current = null;

    if (isBackdropEl(e.target) && startedOnBackdrop) {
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
      ref={dialogRefCallback}
      id={id}
      data-testid={dataTestId}
      aria-modal="true"
      aria-label={ariaLabel ?? (bare ? title : undefined)}
      aria-labelledby={bare ? undefined : titleId}
      aria-describedby={
        ariaDescribedBy ?? (description ? descriptionId : undefined)
      }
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
      {rendered && bare ? (
        children
      ) : rendered ? (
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
                    id={`${titleId}-close`}
                    type="button"
                    onClick={onClose}
                    aria-label="Close dialog"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2"
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            )}
          </div>

          <div
            className={cn(
              "dialog-body-scroll flex-1 overflow-y-auto px-4 py-3 sm:px-6 sm:py-4",
              bodyClassName,
            )}
          >
            {children}
          </div>

          {footer && (
            <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 border-t border-divider-soft bg-canvas px-4 py-3 sm:px-6 sm:py-4">
              {footer}
            </div>
          )}
        </div>
      ) : null}
      {rendered && overlay}
    </dialog>
  );
}

export function useRetainedModalValue<T>(value: T | null): T | null {
  const [retained, setRetained] = React.useState<T | null>(value);
  if (value !== null && value !== retained) {
    setRetained(value);
  }
  const subscribe = React.useCallback(() => {
    if (value !== null || typeof window === "undefined") {
      return () => {};
    }
    const timer = window.setTimeout(() => {
      setRetained(null);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [value]);
  React.useSyncExternalStore(
    subscribe,
    () => value ?? retained,
    () => value,
  );
  return value ?? retained;
}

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
