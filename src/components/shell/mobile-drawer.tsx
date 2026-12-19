"use client";

import * as React from "react";
import { cn } from "@/utils/cn";
import { useActiveGroup } from "./active-group-context";
import { SidebarContent } from "./sidebar-content";

const MOBILE_DRAWER_EXIT_MS = 240;

export interface MobileDrawerProps {
  returnFocusRef?: React.RefObject<HTMLButtonElement | null>;
}

export function MobileDrawer({ returnFocusRef }: MobileDrawerProps) {
  const { mobileDrawerOpen, setMobileDrawerOpen } = useActiveGroup();
  const overlayRef = React.useRef<HTMLDivElement>(null);
  const [prevOpen, setPrevOpen] = React.useState(mobileDrawerOpen);
  const [isRendered, setIsRendered] = React.useState(mobileDrawerOpen);
  const [isVisible, setIsVisible] = React.useState(mobileDrawerOpen);

  if (mobileDrawerOpen !== prevOpen) {
    setPrevOpen(mobileDrawerOpen);
    if (mobileDrawerOpen) {
      setIsRendered(true);
      setIsVisible(false);
    } else {
      setIsVisible(false);
    }
  }

  const closeDrawer = React.useCallback(
    (options?: { restoreFocus?: boolean }) => {
      setMobileDrawerOpen(false);
      if (options?.restoreFocus !== false) {
        queueMicrotask(() => {
          returnFocusRef?.current?.focus();
        });
      }
    },
    [returnFocusRef, setMobileDrawerOpen],
  );

  const attachOverlayRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      overlayRef.current = node;
      if (!node) return;

      if (mobileDrawerOpen) {
        const previousOverflow = document.documentElement.style.overflow;
        document.documentElement.style.overflow = "hidden";

        const handleDocKeyDown = (event: KeyboardEvent) => {
          if (event.key === "Escape") {
            event.preventDefault();
            closeDrawer();
          }
        };

        document.addEventListener("keydown", handleDocKeyDown);

        let raf2 = 0;
        const raf1 = window.requestAnimationFrame(() => {
          raf2 = window.requestAnimationFrame(() => {
            setIsVisible(true);
          });
        });

        return () => {
          overlayRef.current = null;
          window.cancelAnimationFrame(raf1);
          window.cancelAnimationFrame(raf2);
          document.documentElement.style.overflow = previousOverflow;
          document.removeEventListener("keydown", handleDocKeyDown);
        };
      }

      const timer = window.setTimeout(() => {
        setIsRendered(false);
      }, MOBILE_DRAWER_EXIT_MS);

      return () => {
        overlayRef.current = null;
        window.clearTimeout(timer);
      };
    },
    [closeDrawer, mobileDrawerOpen],
  );

  if (!isRendered && !mobileDrawerOpen) {
    return null;
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      closeDrawer();
      return;
    }
    if (e.key === "Tab" && overlayRef.current) {
      const selector =
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
      const focusables = Array.from(
        overlayRef.current.querySelectorAll<HTMLElement>(selector),
      ).filter((el) => {
        const style = window.getComputedStyle(el);
        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          !el.hasAttribute("disabled") &&
          el.getAttribute("aria-hidden") !== "true"
        );
      });
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const activeEl = document.activeElement;
      if (e.shiftKey) {
        if (activeEl === first || !overlayRef.current.contains(activeEl)) {
          e.preventDefault();
          last.focus();
        }
      } else if (activeEl === last || !overlayRef.current.contains(activeEl)) {
        e.preventDefault();
        first.focus();
      }
    }
  };

  const handleBackdropClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === overlayRef.current) {
      closeDrawer();
    }
  };

  return (
    <div
      ref={attachOverlayRef}
      id="mobile-nav-drawer"
      role={mobileDrawerOpen ? "dialog" : undefined}
      aria-modal={mobileDrawerOpen ? "true" : undefined}
      aria-hidden={!mobileDrawerOpen || undefined}
      aria-label={mobileDrawerOpen ? "Mobile navigation" : undefined}
      onKeyDown={handleKeyDown}
      onClick={handleBackdropClick}
      className={cn(
        "fixed inset-0 z-50 flex bg-on-surface/45 backdrop-blur-xs motion-mobile-backdrop lg:hidden",
        isVisible ? "opacity-100" : "pointer-events-none opacity-0",
      )}
    >
      <div
        data-state={isVisible ? "open" : "closed"}
        className={cn(
          "flex h-full w-72 max-w-full flex-col border-r border-outline-variant/60 bg-surface-container-lowest text-on-surface shadow-2xl motion-mobile-drawer",
          isVisible ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <SidebarContent
          collapsed={false}
          isMobile
          onNavigate={() => closeDrawer({ restoreFocus: false })}
          onCloseMobile={() => closeDrawer()}
        />
      </div>
    </div>
  );
}
