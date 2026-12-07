"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Filter,
  Layers,
  PieChart,
  PlusCircle,
  Receipt,
  Scale,
  Search,
  Shield,
  Sliders,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { Button } from "@/components/ui";
import { cn } from "@/utils/cn";
import { useOnboarding } from "./OnboardingContext";
import {
  PAGE_TOURS,
  getRouteTourScope,
  type TourSemanticTone,
  type TourStep,
  type TourStepIconName,
} from "./tour-steps";

interface SpotlightRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface TooltipPosition {
  top: number;
  left: number;
}

const SPOTLIGHT_PADDING = 8;
const TOOLTIP_WIDTH_DESKTOP = 368;
const TOOLTIP_EST_HEIGHT = 232;
const VIEWPORT_MARGIN = 16;
const MOBILE_BOTTOM_NAV_CLEARANCE = 104;
const AUTO_TRIGGER_DELAY_MS = 350;

const TONE_STYLES: Record<
  TourSemanticTone,
  {
    iconTile: string;
    eyebrow: string;
    pillActive: string;
  }
> = {
  primary: {
    iconTile: "surface-info-tint text-primary border",
    eyebrow: "text-primary",
    pillActive: "bg-primary",
  },
  success: {
    iconTile: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    eyebrow: "text-emerald-700",
    pillActive: "bg-success",
  },
  warning: {
    iconTile: "bg-amber-50 text-amber-700 border border-amber-200",
    eyebrow: "text-amber-700",
    pillActive: "bg-warning",
  },
  neutral: {
    iconTile: "bg-surface text-on-surface-variant border border-hairline",
    eyebrow: "text-outline",
    pillActive: "bg-primary",
  },
};

function StepIcon({
  name,
  className,
}: {
  name: TourStepIconName;
  className?: string;
}) {
  const props = {
    className: cn("h-4 w-4", className),
    strokeWidth: 1.75,
    "aria-hidden": true as const,
  };
  switch (name) {
    case "sparkles":
      return <Sparkles {...props} />;
    case "layers":
      return <Layers {...props} />;
    case "calendar":
      return <Calendar {...props} />;
    case "search":
      return <Search {...props} />;
    case "plus-circle":
      return <PlusCircle {...props} />;
    case "scale":
      return <Scale {...props} />;
    case "users":
      return <Users {...props} />;
    case "pie-chart":
      return <PieChart {...props} />;
    case "filter":
      return <Filter {...props} />;
    case "receipt":
      return <Receipt {...props} />;
    case "sliders":
      return <Sliders {...props} />;
    case "wallet":
      return <Wallet {...props} />;
    case "shield":
      return <Shield {...props} />;
    case "trending-up":
      return <TrendingUp {...props} />;
  }
}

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

function findVisibleTargetWithRect(
  selector: string | null
): { el: HTMLElement; rect: DOMRect } | null {
  if (!selector || typeof document === "undefined") return null;
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const style = window.getComputedStyle(el);
      if (style.visibility !== "hidden" && style.display !== "none") {
        return { el, rect };
      }
    }
  }
  return null;
}

function findVisibleTarget(selector: string | null): HTMLElement | null {
  return findVisibleTargetWithRect(selector)?.el ?? null;
}

function findNextAvailableStepIndex(
  steps: readonly TourStep[],
  fromIndex: number,
  direction: 1 | -1
): number | null {
  let idx = fromIndex + direction;
  while (idx >= 0 && idx < steps.length) {
    const step = steps[idx];
    if (step.target === null || findVisibleTarget(step.target) !== null) {
      return idx;
    }
    idx += direction;
  }
  return null;
}

function measureMobileBottomClearance(vh: number): number {
  if (typeof document === "undefined") return MOBILE_BOTTOM_NAV_CLEARANCE;
  let obstacleTop = vh;
  const nav = document.querySelector<HTMLElement>(
    'nav[aria-label="Mobile primary navigation"]'
  );
  if (nav) {
    const navRect = nav.getBoundingClientRect();
    if (navRect.height > 0 && navRect.top < vh) {
      obstacleTop = Math.min(obstacleTop, navRect.top);
    }
  }
  const fab = document.getElementById("mobile-bottom-nav-add-expense-button");
  if (fab) {
    const fabRect = fab.getBoundingClientRect();
    if (fabRect.height > 0 && fabRect.top < vh) {
      obstacleTop = Math.min(obstacleTop, fabRect.top - 4);
    }
  }
  if (obstacleTop < vh) {
    return Math.max(
      MOBILE_BOTTOM_NAV_CLEARANCE,
      Math.ceil(vh - obstacleTop + VIEWPORT_MARGIN)
    );
  }
  return MOBILE_BOTTOM_NAV_CLEARANCE;
}

function computeTooltipPosition(
  rect: SpotlightRect,
  preferred: TourStep["preferredPlacement"] = "bottom",
  vw: number,
  vh: number,
  cardWidth: number = TOOLTIP_WIDTH_DESKTOP,
  cardHeight: number = TOOLTIP_EST_HEIGHT
): TooltipPosition {
  const gap = 14;
  const effectiveWidth = Math.min(
    cardWidth > 0 ? cardWidth : TOOLTIP_WIDTH_DESKTOP,
    Math.max(0, vw - VIEWPORT_MARGIN * 2)
  );
  const effectiveHeight = Math.min(
    cardHeight > 0 ? cardHeight : TOOLTIP_EST_HEIGHT,
    Math.max(0, vh - VIEWPORT_MARGIN * 2)
  );

  const maxLeft = Math.max(
    VIEWPORT_MARGIN,
    vw - effectiveWidth - VIEWPORT_MARGIN
  );
  const maxTop = Math.max(
    VIEWPORT_MARGIN,
    vh - effectiveHeight - VIEWPORT_MARGIN
  );

  const clampX = (x: number) =>
    Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft));
  const clampY = (y: number) =>
    Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop));

  const candidates: Array<{
    side: "top" | "bottom" | "left" | "right";
    fits: boolean;
    pos: TooltipPosition;
  }> = [
    {
      side: "bottom",
      fits: rect.top + rect.height + gap + effectiveHeight + VIEWPORT_MARGIN <= vh,
      pos: {
        top: rect.top + rect.height + gap,
        left: clampX(rect.left + rect.width / 2 - effectiveWidth / 2),
      },
    },
    {
      side: "top",
      fits: rect.top - gap - effectiveHeight - VIEWPORT_MARGIN >= 0,
      pos: {
        top: rect.top - gap - effectiveHeight,
        left: clampX(rect.left + rect.width / 2 - effectiveWidth / 2),
      },
    },
    {
      side: "right",
      fits: rect.left + rect.width + gap + effectiveWidth + VIEWPORT_MARGIN <= vw,
      pos: {
        top: clampY(rect.top + rect.height / 2 - effectiveHeight / 2),
        left: rect.left + rect.width + gap,
      },
    },
    {
      side: "left",
      fits: rect.left - gap - effectiveWidth - VIEWPORT_MARGIN >= 0,
      pos: {
        top: clampY(rect.top + rect.height / 2 - effectiveHeight / 2),
        left: rect.left - gap - effectiveWidth,
      },
    },
  ];

  const ordered = [
    ...candidates.filter((c) => c.side === preferred),
    ...candidates.filter((c) => c.side !== preferred),
  ];

  const match = ordered.find((c) => c.fits) ?? ordered[0];
  return {
    top: clampY(match.pos.top),
    left: clampX(match.pos.left),
  };
}

export function TourSpotlightOverlay() {
  const pathname = usePathname();
  const {
    hydrated,
    isTourOpen,
    activeScope,
    activeStepIndex,
    startTour,
    closeTour,
    goToStep,
    hasSeenScope,
  } = useOnboarding();

  const [spotlightRect, setSpotlightRect] = React.useState<SpotlightRect | null>(null);
  const [viewport, setViewport] = React.useState({ width: 1280, height: 800 });
  const [cardSize, setCardSize] = React.useState({
    width: TOOLTIP_WIDTH_DESKTOP,
    height: TOOLTIP_EST_HEIGHT,
  });
  const [mobileBottomOffset, setMobileBottomOffset] = React.useState(
    MOBILE_BOTTOM_NAV_CLEARANCE
  );
  const cardRef = React.useRef<HTMLDivElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  const prevPathnameRef = React.useRef(pathname);
  React.useEffect(() => {
    if (prevPathnameRef.current !== pathname) {
      prevPathnameRef.current = pathname;
      if (isTourOpen) {
        closeTour(false);
      }
    }
  }, [pathname, isTourOpen, closeTour]);

  // Auto-trigger on first visit per page once hydrated and at least one visible target exists
  React.useEffect(() => {
    if (!hydrated || isTourOpen) return;
    if (typeof document !== "undefined" && document.querySelector("dialog[open]")) return;
    const scope = getRouteTourScope(pathname ?? "");
    if (!scope || hasSeenScope(scope)) return;

    let cancelled = false;
    let attempts = 0;
    const MAX_ATTEMPTS = 6;
    let timerId: number | undefined;

    const tryTrigger = () => {
      if (cancelled) return;
      if (typeof document !== "undefined" && document.querySelector("dialog[open]")) return;
      const steps = PAGE_TOURS[scope];
      const hasVisibleTarget = steps.some(
        (s) => s.target !== null && findVisibleTarget(s.target) !== null
      );
      if (hasVisibleTarget) {
        startTour(scope);
        return;
      }
      attempts += 1;
      if (attempts < MAX_ATTEMPTS) {
        timerId = window.setTimeout(tryTrigger, AUTO_TRIGGER_DELAY_MS);
      }
    };

    timerId = window.setTimeout(tryTrigger, AUTO_TRIGGER_DELAY_MS);

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [hydrated, pathname, isTourOpen, hasSeenScope, startTour]);

  const steps = React.useMemo(
    () => (activeScope ? PAGE_TOURS[activeScope] : []),
    [activeScope]
  );
  const step = steps[activeStepIndex] ?? steps[0];

  const isMobile = viewport.width < 640;

  const measureCurrentTarget = React.useCallback(() => {
    if (typeof window === "undefined") return;
    const clientW = document.documentElement?.clientWidth ?? 0;
    const clientH = document.documentElement?.clientHeight ?? 0;
    const nextW = clientW > 0 ? Math.min(window.innerWidth, clientW) : window.innerWidth;
    const nextH = clientH > 0 ? Math.min(window.innerHeight, clientH) : window.innerHeight;
    setViewport((prev) =>
      prev.width === nextW && prev.height === nextH
        ? prev
        : { width: nextW, height: nextH }
    );

    const nextBottomOffset = measureMobileBottomClearance(nextH);
    setMobileBottomOffset((prev) =>
      prev === nextBottomOffset ? prev : nextBottomOffset
    );

    const cardEl = cardRef.current;
    if (cardEl) {
      const cardRect = cardEl.getBoundingClientRect();
      if (cardRect.width > 0 && cardRect.height > 0) {
        const measuredW = Math.ceil(cardRect.width);
        const measuredH = Math.ceil(cardRect.height);
        setCardSize((prev) =>
          prev.width === measuredW && prev.height === measuredH
            ? prev
            : { width: measuredW, height: measuredH }
        );
      }
    }

    if (!isTourOpen || !step || step.target === null) {
      setSpotlightRect((prev) => (prev === null ? prev : null));
      return;
    }

    const found = findVisibleTargetWithRect(step.target);
    if (!found) {
      setSpotlightRect((prev) => (prev === null ? prev : null));
      return;
    }

    const r = found.rect;
    const nextRect: SpotlightRect = {
      top: Math.max(4, r.top - SPOTLIGHT_PADDING),
      left: Math.max(4, r.left - SPOTLIGHT_PADDING),
      width: r.width + SPOTLIGHT_PADDING * 2,
      height: r.height + SPOTLIGHT_PADDING * 2,
    };
    setSpotlightRect((prev) =>
      prev &&
      prev.top === nextRect.top &&
      prev.left === nextRect.left &&
      prev.width === nextRect.width &&
      prev.height === nextRect.height
        ? prev
        : nextRect
    );
  }, [isTourOpen, step]);

  React.useLayoutEffect(() => {
    if (!isTourOpen || !step) return;

    const initialFound = step.target ? findVisibleTargetWithRect(step.target) : null;
    if (initialFound && typeof initialFound.el.scrollIntoView === "function") {
      const r = initialFound.rect;
      const inView = r.top >= 48 && r.bottom <= window.innerHeight - 48;
      if (!inView) {
        const prefersReducedMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        initialFound.el.scrollIntoView({
          behavior: prefersReducedMotion ? "auto" : "smooth",
          block: "center",
        });
      }
    }

    let rafGateId: number | null = null;
    const scheduleMeasure = () => {
      if (rafGateId !== null) return;
      rafGateId = window.requestAnimationFrame(() => {
        rafGateId = null;
        measureCurrentTarget();
      });
    };

    // eslint-disable-next-line react-hooks/set-state-in-effect -- synchronous DOM layout measurement before paint
    measureCurrentTarget();
    const initialRafId = window.requestAnimationFrame(measureCurrentTarget);
    const settleTimer = window.setTimeout(measureCurrentTarget, 220);

    window.addEventListener("resize", scheduleMeasure);
    window.addEventListener("scroll", scheduleMeasure, {
      capture: true,
      passive: true,
    });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined" && initialFound) {
      observer = new ResizeObserver(scheduleMeasure);
      observer.observe(initialFound.el);
    }

    return () => {
      window.cancelAnimationFrame(initialRafId);
      if (rafGateId !== null) {
        window.cancelAnimationFrame(rafGateId);
        rafGateId = null;
      }
      window.clearTimeout(settleTimer);
      window.removeEventListener("resize", scheduleMeasure);
      window.removeEventListener("scroll", scheduleMeasure, { capture: true });
      observer?.disconnect();
    };
  }, [isTourOpen, step, measureCurrentTarget]);

  const availableSteps = React.useMemo(() => {
    if (!isTourOpen) return [];
    return steps.filter(
      (s) => s.target === null || findVisibleTarget(s.target) !== null
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isTourOpen, steps, viewport.width, viewport.height]);

  const nextAvailableIndex = React.useMemo(
    () => (isTourOpen ? findNextAvailableStepIndex(steps, activeStepIndex, 1) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isTourOpen, steps, activeStepIndex, viewport.width, viewport.height]
  );
  const prevAvailableIndex = React.useMemo(
    () => (isTourOpen ? findNextAvailableStepIndex(steps, activeStepIndex, -1) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isTourOpen, steps, activeStepIndex, viewport.width, viewport.height]
  );

  const isFirstStep = prevAvailableIndex === null;
  const isLastStep = nextAvailableIndex === null;

  const progressSteps =
    availableSteps.length > 0 ? availableSteps : step ? [step] : [];
  const currentProgressIndex = Math.max(
    0,
    progressSteps.findIndex((s) => s.id === step?.id)
  );
  const displayStepNumber = currentProgressIndex + 1;
  const displayTotalSteps = progressSteps.length;

  const handleNext = React.useCallback(() => {
    if (nextAvailableIndex !== null) {
      goToStep(nextAvailableIndex);
    } else {
      closeTour(true);
    }
  }, [nextAvailableIndex, goToStep, closeTour]);

  const handlePrev = React.useCallback(() => {
    if (prevAvailableIndex !== null) {
      goToStep(prevAvailableIndex);
    }
  }, [prevAvailableIndex, goToStep]);

  const isOverlayOpen = isTourOpen && Boolean(activeScope) && Boolean(step);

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

  React.useEffect(() => {
    if (!isTourOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (typeof document !== "undefined" && document.querySelector("dialog[open]")) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeTour(true);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        handleNext();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        handlePrev();
      } else if (e.key === "Tab") {
        const card = cardRef.current;
        if (!card) return;
        const focusables = getVisibleFocusableElements(card);
        if (focusables.length === 0) {
          e.preventDefault();
          card.focus();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const activeEl = document.activeElement;
        if (e.shiftKey) {
          if (activeEl === first || !card.contains(activeEl)) {
            e.preventDefault();
            last.focus();
          }
        } else if (activeEl === last || !card.contains(activeEl)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isTourOpen, closeTour, handleNext, handlePrev]);

  if (!isTourOpen || !activeScope || !step) {
    return null;
  }

  const toneStyle = TONE_STYLES[step.tone];
  const formattedEyebrow = step.eyebrow.replace(
    /\d+\s+OF\s+\d+/i,
    `${displayStepNumber} OF ${displayTotalSteps}`
  );

  const tooltipPos =
    !isMobile && spotlightRect
      ? computeTooltipPosition(
          spotlightRect,
          step.preferredPlacement,
          viewport.width,
          viewport.height,
          cardSize.width,
          cardSize.height
        )
      : null;

  const maxCardWidth = Math.max(0, viewport.width - VIEWPORT_MARGIN * 2);

  return (
    <div
      data-testid="tour-spotlight-overlay"
      data-scope={activeScope}
      className="fixed inset-0 tour-layer-backdrop"
    >
      {/* Dimmed backdrop when centered (no target) */}
      {!spotlightRect && (
        <div
          data-testid="tour-backdrop"
          onClick={() => closeTour(true)}
          className="fixed inset-0 bg-on-surface/40 backdrop-blur-xs transition-opacity duration-200"
        />
      )}

      {/* Smooth rounded spotlight cutout with subtle LedgerSplit focus ring */}
      {spotlightRect && (
        <>
          <div
            onClick={() => closeTour(true)}
            className="fixed inset-0"
            aria-hidden="true"
          />
          <div
            data-testid="tour-spotlight-cutout"
            aria-hidden="true"
            className="tour-spotlight-transition pointer-events-none fixed rounded-panel border-2 border-primary-focus"
            style={{
              top: spotlightRect.top,
              left: spotlightRect.left,
              width: spotlightRect.width,
              height: spotlightRect.height,
              boxShadow: "0 0 0 9999px rgba(29, 29, 31, 0.42)",
            }}
          />
        </>
      )}

      {/* Tour popover card — strictly LedgerSplit Design Sheet (18px card, hairline, Apple overlay shadow) */}
      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        aria-describedby="tour-spotlight-description"
        data-testid="tour-tooltip-card"
        data-placement={isMobile ? "mobile-dock" : spotlightRect ? "anchored" : "centered"}
        className={cn(
          "tour-card-enter fixed tour-layer-card overflow-hidden rounded-card border border-hairline bg-canvas text-on-surface surface-tour-shadow",
          !spotlightRect &&
            "left-1/2 top-1/2 dialog-shell-width max-w-md -translate-x-1/2 -translate-y-1/2",
          spotlightRect && isMobile && "inset-x-3 max-w-none",
          spotlightRect && !isMobile && "tour-card-width tour-spotlight-transition"
        )}
        style={
          spotlightRect && !isMobile && tooltipPos
            ? {
                top: tooltipPos.top,
                left: tooltipPos.left,
                maxWidth: maxCardWidth,
              }
            : spotlightRect && isMobile
              ? {
                  bottom: mobileBottomOffset,
                  maxWidth: maxCardWidth,
                }
              : {
                  maxWidth: maxCardWidth,
                }
        }
      >
        <div className="p-5">
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {`Step ${displayStepNumber} of ${displayTotalSteps}: ${step.title}`}
          </div>

          {/* Top eyebrow + close button */}
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-label-sm font-semibold uppercase tracking-wider",
                toneStyle.eyebrow
              )}
            >
              {formattedEyebrow}
            </span>
            <Button
              id="tour-spotlight-close-btn"
              type="button"
              variant="icon-circle"
              size="sm"
              onClick={() => closeTour(true)}
              aria-label="Close product tour"
              className="h-9 w-9 min-h-9 min-w-9 shrink-0 border-transparent bg-surface text-outline hover:bg-surface-container-high hover:text-on-surface"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </div>

          {/* Icon tile + heading + description */}
          <div className="mt-3 flex items-start gap-3.5">
            <span
              className={cn(
                "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                toneStyle.iconTile
              )}
            >
              <StepIcon name={step.icon} />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="text-base font-semibold leading-snug tracking-tight text-on-surface">
                {step.title}
              </h3>
              <p
                id="tour-spotlight-description"
                className="mt-1 text-body-sm leading-relaxed text-outline"
              >
                {step.description}
              </p>
            </div>
          </div>

          {/* Step progress pills */}
          <div
            className="mt-4 flex items-center justify-between gap-2"
            aria-label={`Step ${displayStepNumber} of ${displayTotalSteps}`}
          >
            <div className="flex items-center gap-1.5">
              {progressSteps.map((s) => {
                const isActive = s.id === step.id;
                return (
                  <span
                    key={s.id}
                    className={cn(
                      "h-1.5 rounded-full transition-all duration-200 ease-out",
                      isActive ? cn("w-5", toneStyle.pillActive) : "w-1.5 bg-hairline"
                    )}
                  />
                );
              })}
            </div>
            <span className="text-label-sm font-medium tabular-nums text-outline">
              {displayStepNumber} / {displayTotalSteps}
            </span>
          </div>

          {/* Footer actions — LedgerSplit pill buttons */}
          <div className="mt-4 flex items-center justify-between gap-2 border-t border-divider-soft pt-3.5">
            {isFirstStep ? (
              <Button
                id="tour-spotlight-skip-btn"
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => closeTour(true)}
                className="min-h-9 h-10 sm:h-9"
              >
                Skip
              </Button>
            ) : (
              <Button
                id="tour-spotlight-back-btn"
                type="button"
                variant="secondary"
                size="sm"
                onClick={handlePrev}
                disabled={prevAvailableIndex === null}
              >
                <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                Back
              </Button>
            )}

            <div className="flex items-center gap-2">
              {!isFirstStep && !isLastStep && (
                <Button
                  id="tour-spotlight-footer-skip-btn"
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => closeTour(true)}
                  className="min-h-9 h-10 sm:h-9"
                >
                  Skip
                </Button>
              )}

              <Button
                id="tour-spotlight-next-btn"
                type="button"
                variant="primary"
                size="sm"
                onClick={handleNext}
              >
                {isLastStep ? (
                  <>
                    Done
                    <Check className="h-3.5 w-3.5" strokeWidth={2} aria-hidden="true" />
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
