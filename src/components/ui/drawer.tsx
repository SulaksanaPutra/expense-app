"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import { getFocusableElements } from "@/utils/focus";

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  ariaDescribedBy?: string;
  headerIcon?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  closeOnBackdropClick?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  id?: string;
  className?: string;
  bodyClassName?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

let openDrawerCount = 0;
let previousBodyOverflow: string | null = null;

function lockBodyScroll() {
  if (typeof document === "undefined") return;
  if (openDrawerCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  openDrawerCount += 1;
}

function unlockBodyScroll() {
  if (typeof document === "undefined") return;
  openDrawerCount = Math.max(0, openDrawerCount - 1);
  if (openDrawerCount === 0) {
    document.body.style.overflow = previousBodyOverflow ?? "";
    previousBodyOverflow = null;
  }
}

const emptySubscribe = () => () => {};

function shouldAnimateDrawerExit(): boolean {
  if (typeof window === "undefined") return false;
  if (
    typeof Element === "undefined" ||
    typeof Element.prototype.getAnimations !== "function"
  ) {
    return false;
  }
  if (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return false;
  }
  return true;
}

export function Drawer({
  open,
  onClose,
  title,
  description,
  ariaDescribedBy,
  headerIcon,
  headerActions,
  children,
  footer,
  closeOnBackdropClick = true,
  closeOnEscape = true,
  showCloseButton = true,
  id,
  className,
  bodyClassName,
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}: DrawerProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const backdropRef = React.useRef<HTMLDivElement>(null);
  const pointerDownTargetRef = React.useRef<EventTarget | null>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);
  const onCloseRef = React.useRef(onClose);
  const closeOnEscapeRef = React.useRef(closeOnEscape);
  const titleId = React.useId();
  const descriptionId = React.useId();
  const isClient = React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [isClosing, setIsClosing] = React.useState(false);

  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      if (isClosing) setIsClosing(false);
    } else if (shouldAnimateDrawerExit()) {
      setIsClosing(true);
    }
  }

  const syncPropsRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      onCloseRef.current = onClose;
      closeOnEscapeRef.current = closeOnEscape;
    },
    [onClose, closeOnEscape],
  );

  const panelRefCallback = React.useCallback(
    (panel: HTMLDivElement | null) => {
      panelRef.current = panel;
      if (!panel) return;

      if (document.activeElement instanceof HTMLElement) {
        previousFocusRef.current = document.activeElement;
      }

      lockBodyScroll();

      const autoFocused = panel.querySelector<HTMLElement>(
        "[data-autofocus='true'], [autofocus]",
      );
      if (autoFocused) {
        autoFocused.focus();
      } else if (
        !document.activeElement ||
        !panel.contains(document.activeElement)
      ) {
        const focusables = getFocusableElements(panel);
        if (focusables.length > 0) {
          focusables[0].focus();
        } else {
          panel.focus();
        }
      }

      const handleDocumentKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          if (e.defaultPrevented) return;
          if (!closeOnEscapeRef.current) {
            e.preventDefault();
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
          return;
        }

        if (e.key === "Tab") {
          const focusables = getFocusableElements(panel);
          if (focusables.length === 0) {
            e.preventDefault();
            panel.focus();
            return;
          }

          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement as HTMLElement | null;

          if (!active || !panel.contains(active)) {
            e.preventDefault();
            (e.shiftKey ? last : first).focus();
            return;
          }

          if (e.shiftKey && active === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && active === last) {
            e.preventDefault();
            first.focus();
          }
        }
      };

      document.addEventListener("keydown", handleDocumentKeyDown);

      return () => {
        document.removeEventListener("keydown", handleDocumentKeyDown);
        unlockBodyScroll();
        const prev = previousFocusRef.current;
        previousFocusRef.current = null;
        if (prev && prev.isConnected) {
          prev.focus();
        }
        panelRef.current = null;
      };
    },
    [],
  );

  const closingFallbackRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      syncPropsRef(node);
      if (!node || !isClosing) return;
      const timer = window.setTimeout(() => {
        setIsClosing(false);
      }, 240);
      return () => {
        window.clearTimeout(timer);
      };
    },
    [syncPropsRef, isClosing],
  );

  if (!open && !isClosing) return null;

  const handleBackdropPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointerDownTargetRef.current = e.target;
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!closeOnBackdropClick) return;
    const startedOnBackdrop =
      pointerDownTargetRef.current === null ||
      pointerDownTargetRef.current === backdropRef.current;
    pointerDownTargetRef.current = null;

    if (e.target === backdropRef.current && startedOnBackdrop) {
      onClose();
    }
  };

  const drawerContent = (
    <div
      ref={closingFallbackRef}
      className={cn(
        "fixed inset-0 z-50 flex justify-end overflow-hidden",
        isClosing && "pointer-events-none",
      )}
    >
      <div
        ref={backdropRef}
        id={id ? `${id}-backdrop` : `${titleId}-backdrop`}
        data-testid={dataTestId ? `${dataTestId}-backdrop` : "drawer-backdrop"}
        aria-label="Close drawer"
        onPointerDown={handleBackdropPointerDown}
        onClick={handleBackdropClick}
        aria-hidden="true"
        className={cn(
          isClosing ? "motion-backdrop-out" : "motion-backdrop-in",
          "motion-reduce:transition-none motion-reduce:animate-none fixed inset-0 bg-on-surface/45 backdrop-blur-xs",
        )}
      />
      <div
        ref={panelRefCallback}
        id={id}
        data-testid={dataTestId}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={titleId}
        aria-describedby={
          ariaDescribedBy ?? (description ? descriptionId : undefined)
        }
        tabIndex={-1}
        onAnimationEnd={(e) => {
          if (isClosing && e.target === e.currentTarget) {
            setIsClosing(false);
          }
        }}
        className={cn(
          isClosing ? "motion-drawer-out" : "motion-drawer-in",
          "motion-reduce:transition-none motion-reduce:animate-none relative z-10 flex h-dvh w-full max-w-full flex-col overflow-hidden border-l border-hairline bg-canvas text-on-surface shadow-xl focus:outline-none lg:max-w-140",
          className,
        )}
      >
        <header className="sticky top-0 z-10 flex shrink-0 items-center justify-between gap-3 border-b border-hairline bg-canvas px-4 py-3.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            {headerIcon && (
              <span
                className="inline-flex shrink-0 items-center justify-center"
                aria-hidden="true"
              >
                {headerIcon}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <h2
                id={titleId}
                className="truncate text-headline-sm text-ink"
              >
                {title}
              </h2>
              {description && (
                <p
                  id={descriptionId}
                  className="truncate text-body-sm text-ink-muted-48"
                >
                  {description}
                </p>
              )}
            </div>
          </div>
          {(headerActions || showCloseButton) && (
            <div className="flex shrink-0 items-center gap-1.5">
              {headerActions}
              {showCloseButton && (
                <Button
                  id={`${titleId}-close`}
                  variant="icon-circle"
                  size="sm"
                  onClick={onClose}
                  aria-label="Close drawer"
                  className="h-8 w-8 border-transparent bg-transparent text-on-surface-variant hover:text-on-surface"
                >
                  <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                </Button>
              )}
            </div>
          )}
        </header>

        <div
          className={cn(
            "dialog-body-scroll min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-4 py-4 sm:px-6 sm:py-5",
            bodyClassName,
          )}
        >
          {children}
        </div>

        {footer && (
          <footer className="sticky bottom-0 z-10 shrink-0 border-t border-hairline bg-canvas px-4 py-3">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );

  if (isClient) {
    return createPortal(drawerContent, document.body);
  }

  return drawerContent;
}
