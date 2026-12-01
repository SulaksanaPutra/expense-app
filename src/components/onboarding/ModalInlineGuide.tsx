"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, Check, HelpCircle, X } from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import { useOnboarding } from "./OnboardingContext";
import { MODAL_GUIDES, type ModalGuideScope } from "./tour-steps";

export interface ModalInlineGuideProps {
  scope: ModalGuideScope;
  open: boolean;
  activeSection?: string | null;
  onActiveSectionChange?: (sectionId: string | null) => void;
  replayEpoch?: number;
  className?: string;
}

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface PopoverPosition {
  top: number;
  left: number;
}

const SPOTLIGHT_PADDING = 6;
const POPOVER_MAX_WIDTH = 340;
const POPOVER_EST_HEIGHT = 188;
const VIEWPORT_MARGIN = 16;
const AUTO_OPEN_RETRY_MS = 180;
const AUTO_OPEN_MAX_ATTEMPTS = 4;

function getVisibleFocusableElements(container: HTMLElement | null): HTMLElement[] {
  if (!container) return [];
  const selector =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => {
      const style = window.getComputedStyle(el);
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        !el.hasAttribute("disabled") &&
        el.getAttribute("aria-hidden") !== "true"
      );
    }
  );
}

function findModalTourTarget(sectionId: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const selector = `[data-modal-tour="${sectionId}"]`;
  const openDialogs = document.querySelectorAll<HTMLElement>("dialog[open]");
  for (const dialog of openDialogs) {
    const match = dialog.querySelector<HTMLElement>(selector);
    if (match) return match;
  }
  return document.querySelector<HTMLElement>(selector);
}

function isElementVisible(el: HTMLElement | null): el is HTMLElement {
  if (!el || typeof window === "undefined") return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

function computePopoverPosition(
  rect: SpotlightRect,
  vw: number,
  vh: number
): PopoverPosition {
  const cardWidth = Math.min(POPOVER_MAX_WIDTH, vw - VIEWPORT_MARGIN * 2);
  const gap = 12;

  const clampX = (x: number) =>
    Math.max(VIEWPORT_MARGIN, Math.min(x, vw - cardWidth - VIEWPORT_MARGIN));
  const clampY = (y: number) =>
    Math.max(
      VIEWPORT_MARGIN,
      Math.min(y, vh - POPOVER_EST_HEIGHT - VIEWPORT_MARGIN)
    );

  const candidates: Array<{ fits: boolean; pos: PopoverPosition }> = [
    // Bottom
    {
      fits: rect.top + rect.height + gap + POPOVER_EST_HEIGHT + VIEWPORT_MARGIN <= vh,
      pos: {
        top: rect.top + rect.height + gap,
        left: clampX(rect.left + rect.width / 2 - cardWidth / 2),
      },
    },
    // Top
    {
      fits: rect.top - gap - POPOVER_EST_HEIGHT - VIEWPORT_MARGIN >= 0,
      pos: {
        top: rect.top - gap - POPOVER_EST_HEIGHT,
        left: clampX(rect.left + rect.width / 2 - cardWidth / 2),
      },
    },
    // Right
    {
      fits: rect.left + rect.width + gap + cardWidth + VIEWPORT_MARGIN <= vw,
      pos: {
        top: clampY(rect.top + rect.height / 2 - POPOVER_EST_HEIGHT / 2),
        left: rect.left + rect.width + gap,
      },
    },
    // Left
    {
      fits: rect.left - gap - cardWidth - VIEWPORT_MARGIN >= 0,
      pos: {
        top: clampY(rect.top + rect.height / 2 - POPOVER_EST_HEIGHT / 2),
        left: rect.left - gap - cardWidth,
      },
    },
  ];

  const match = candidates.find((c) => c.fits) ?? candidates[0];
  return {
    top: clampY(match.pos.top),
    left: clampX(match.pos.left),
  };
}

export function ModalInlineGuide({
  scope,
  open,
  activeSection: _activeSection,
  onActiveSectionChange,
  replayEpoch = 0,
  className,
}: ModalInlineGuideProps) {
  const { hydrated, hasSeenScope, markScopeSeen } = useOnboarding();
  const steps = MODAL_GUIDES[scope];

  const [isGuideOpen, setIsGuideOpen] = React.useState(false);
  const [stepIndex, setStepIndex] = React.useState(0);
  const [spotlightRect, setSpotlightRect] = React.useState<SpotlightRect | null>(
    null
  );
  const [viewport, setViewport] = React.useState({ width: 1280, height: 800 });

  const onActiveSectionChangeRef = React.useRef(onActiveSectionChange);
  onActiveSectionChangeRef.current = onActiveSectionChange;

  const autoCheckedForOpenRef = React.useRef(false);
  const prevReplayEpochRef = React.useRef(replayEpoch);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  // Auto-open on first open when scope has not been seen yet and at least one visible target exists
  React.useEffect(() => {
    if (!open) {
      autoCheckedForOpenRef.current = false;
      setIsGuideOpen(false);
      setSpotlightRect(null);
      return;
    }

    if (!hydrated || autoCheckedForOpenRef.current) return;

    if (hasSeenScope(scope)) {
      autoCheckedForOpenRef.current = true;
      return;
    }

    let cancelled = false;
    let attempts = 0;
    let timerId: number | undefined;

    const tryAutoOpen = () => {
      if (cancelled) return;
      const hasVisible = steps.some((s) =>
        isElementVisible(findModalTourTarget(s.sectionId))
      );
      if (hasVisible) {
        autoCheckedForOpenRef.current = true;
        setStepIndex(0);
        setIsGuideOpen(true);
        return;
      }
      attempts += 1;
      if (attempts < AUTO_OPEN_MAX_ATTEMPTS) {
        timerId = window.setTimeout(tryAutoOpen, AUTO_OPEN_RETRY_MS);
      } else {
        autoCheckedForOpenRef.current = true;
      }
    };

    tryAutoOpen();

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [open, hydrated, scope, hasSeenScope, steps]);

  // Support external replay trigger via replayEpoch (works even in 0x0 jsdom)
  React.useEffect(() => {
    if (replayEpoch !== prevReplayEpochRef.current) {
      prevReplayEpochRef.current = replayEpoch;
      if (open && replayEpoch > 0) {
        setStepIndex(0);
        setIsGuideOpen(true);
      }
    }
  }, [replayEpoch, open]);

  // Notify parent modal of active section while open
  React.useEffect(() => {
    if (open && isGuideOpen) {
      const current = steps[stepIndex] ?? steps[0];
      onActiveSectionChangeRef.current?.(current?.sectionId ?? null);
    } else {
      onActiveSectionChangeRef.current?.(null);
    }
  }, [open, isGuideOpen, stepIndex, steps]);

  const currentStep = steps[stepIndex] ?? steps[0];

  const measureCurrentTarget = React.useCallback(() => {
    if (typeof window === "undefined") return;
    setViewport({ width: window.innerWidth, height: window.innerHeight });

    if (!open || !isGuideOpen || !currentStep) {
      setSpotlightRect(null);
      return;
    }

    const el = findModalTourTarget(currentStep.sectionId);
    if (!isElementVisible(el)) {
      setSpotlightRect(null);
      return;
    }

    const r = el.getBoundingClientRect();
    setSpotlightRect({
      top: Math.max(4, r.top - SPOTLIGHT_PADDING),
      left: Math.max(4, r.left - SPOTLIGHT_PADDING),
      width: r.width + SPOTLIGHT_PADDING * 2,
      height: r.height + SPOTLIGHT_PADDING * 2,
    });
  }, [open, isGuideOpen, currentStep]);

  // Scroll target into view inside .dialog-body-scroll & track geometry
  React.useEffect(() => {
    if (!open || !isGuideOpen || !currentStep) return;

    const el = findModalTourTarget(currentStep.sectionId);
    if (isElementVisible(el) && typeof el.scrollIntoView === "function") {
      const scrollContainer = el.closest<HTMLElement>(".dialog-body-scroll");
      const r = el.getBoundingClientRect();
      if (scrollContainer) {
        const cr = scrollContainer.getBoundingClientRect();
        const inContainerView = r.top >= cr.top + 16 && r.bottom <= cr.bottom - 16;
        if (!inContainerView) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      } else {
        const inView = r.top >= 48 && r.bottom <= window.innerHeight - 48;
        if (!inView) {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    }

    measureCurrentTarget();
    const rafId = window.requestAnimationFrame(measureCurrentTarget);
    const settleTimer = window.setTimeout(measureCurrentTarget, 220);

    window.addEventListener("resize", measureCurrentTarget);
    window.addEventListener("scroll", measureCurrentTarget, true);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && el) {
      observer = new ResizeObserver(measureCurrentTarget);
      observer.observe(el);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(settleTimer);
      window.removeEventListener("resize", measureCurrentTarget);
      window.removeEventListener("scroll", measureCurrentTarget, true);
      observer?.disconnect();
    };
  }, [open, isGuideOpen, currentStep, measureCurrentTarget]);

  const handleClose = React.useCallback(() => {
    setIsGuideOpen(false);
    markScopeSeen(scope);
    onActiveSectionChangeRef.current?.(null);
  }, [markScopeSeen, scope]);

  const isOverlayOpen = open && isGuideOpen && steps.length > 0;

  React.useEffect(() => {
    if (!isOverlayOpen) return;
    const prev =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    previousFocusRef.current = prev;

    const card = cardRef.current;
    if (card && !card.contains(document.activeElement)) {
      const focusables = getVisibleFocusableElements(card);
      (focusables[0] ?? card).focus();
    }

    return () => {
      const toRestore = previousFocusRef.current;
      previousFocusRef.current = null;
      if (
        toRestore &&
        typeof toRestore.focus === "function" &&
        document.contains(toRestore)
      ) {
        toRestore.focus();
      }
    };
  }, [isOverlayOpen]);

  // Capture Escape & Tab in capture phase so dismissing/navigating the guide never leaks to the underlying modal
  React.useEffect(() => {
    if (!open || !isGuideOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        handleClose();
      } else if (e.key === "Tab") {
        const card = cardRef.current;
        if (!card) return;
        const focusables = getVisibleFocusableElements(card);
        if (focusables.length === 0) {
          e.preventDefault();
          e.stopPropagation();
          card.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const activeEl = document.activeElement;
        if (e.shiftKey) {
          if (activeEl === first || !card.contains(activeEl)) {
            e.preventDefault();
            e.stopPropagation();
            last.focus();
          }
        } else if (activeEl === last || !card.contains(activeEl)) {
          e.preventDefault();
          e.stopPropagation();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, isGuideOpen, handleClose]);

  const handleNext = React.useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex((prev) => prev + 1);
    } else {
      handleClose();
    }
  }, [stepIndex, steps.length, handleClose]);

  const handlePrev = React.useCallback(() => {
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  if (!open || !isGuideOpen || steps.length === 0) {
    return null;
  }

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  const popoverPos = spotlightRect
    ? computePopoverPosition(spotlightRect, viewport.width, viewport.height)
    : null;

  return (
    <div
      data-testid={`modal-spotlight-overlay-${scope}`}
      className="fixed inset-0 tour-layer-backdrop"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Dimmed backdrop outside spotlight/popover */}
      <div
        data-testid={`modal-guide-backdrop-${scope}`}
        aria-hidden="true"
        onClick={(e) => {
          e.stopPropagation();
          handleClose();
        }}
        className={cn(
          "fixed inset-0",
          !spotlightRect && "bg-on-surface/35 backdrop-blur-xs"
        )}
      />

      {/* Crisp Design-Sheet spotlight cutout around target */}
      {spotlightRect && (
        <div
          data-testid={`modal-guide-spotlight-${scope}`}
          aria-hidden="true"
          className="pointer-events-none fixed rounded-panel border-2 border-primary-focus"
          style={{
            top: spotlightRect.top,
            left: spotlightRect.left,
            width: spotlightRect.width,
            height: spotlightRect.height,
            boxShadow: "0 0 0 9999px rgba(29, 29, 31, 0.36)",
            transition:
              "top 200ms cubic-bezier(0.22, 1, 0.36, 1), left 200ms cubic-bezier(0.22, 1, 0.36, 1), width 200ms cubic-bezier(0.22, 1, 0.36, 1), height 200ms cubic-bezier(0.22, 1, 0.36, 1)",
          }}
        />
      )}

      {/* Floating Design-Sheet popover card (role="region" so modal getByRole("dialog") stays unambiguous) */}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="region"
        aria-label="Quick guide"
        data-testid={`modal-inline-guide-${scope}`}
        data-placement={spotlightRect ? "anchored" : "centered"}
        className={cn(
          "tour-card-enter fixed tour-layer-card modal-tour-card-width rounded-card border border-hairline bg-canvas p-4 text-on-surface surface-tour-shadow",
          !spotlightRect && "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
          className
        )}
        style={
          spotlightRect && popoverPos
            ? {
                top: popoverPos.top,
                left: popoverPos.left,
                transition:
                  "top 200ms cubic-bezier(0.22, 1, 0.36, 1), left 200ms cubic-bezier(0.22, 1, 0.36, 1)",
              }
            : undefined
        }
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-label-sm font-semibold uppercase tracking-wider text-primary">
              {currentStep.eyebrow}
            </p>
            <h4 className="mt-1 text-sm font-semibold leading-snug text-on-surface">
              {currentStep.title}
            </h4>
            <p className="mt-1 text-body-sm leading-relaxed text-on-surface-variant">
              {currentStep.description}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Dismiss quick guide"
            className="inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-low text-outline transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus"
          >
            <X className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-divider-soft pt-2.5">
          <span className="text-label-sm font-medium tabular-nums text-outline">
            {stepIndex + 1} / {steps.length}
          </span>

          <div className="flex items-center gap-1.5">
            {!isFirst && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handlePrev}
                className="h-7 px-2.5 text-xs"
              >
                <ArrowLeft className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                Back
              </Button>
            )}
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleNext}
              className="h-7 px-3 text-xs"
            >
              {isLast ? (
                <>
                  Got it
                  <Check className="h-3 w-3" strokeWidth={2} aria-hidden="true" />
                </>
              ) : (
                <>
                  Next
                  <ArrowRight className="h-3 w-3" strokeWidth={1.75} aria-hidden="true" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export const ModalSpotlightOverlay = ModalInlineGuide;

export interface ModalGuideReplayButtonProps {
  onClick: () => void;
  label?: string;
  className?: string;
}

export function ModalGuideReplayButton({
  onClick,
  label = "Show quick guide",
  className,
}: ModalGuideReplayButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-low text-outline transition-colors hover-info-tint hover:text-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
        className
      )}
    >
      <HelpCircle className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
