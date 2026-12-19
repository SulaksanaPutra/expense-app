"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { getVisibleFocusableElements } from "@/utils/dom";
import { useOnboarding } from "@/components/shared/onboarding-context";
import {
  PAGE_TOURS,
  getRouteTourScope,
} from "@/components/shared/utils/tour-steps";
import {
  AUTO_TRIGGER_DELAY_MS,
  MOBILE_BOTTOM_NAV_CLEARANCE,
  SPOTLIGHT_PADDING,
  TOOLTIP_EST_HEIGHT,
  TOOLTIP_WIDTH_DESKTOP,
  VIEWPORT_MARGIN,
  computeTooltipPosition,
  findNextAvailableStepIndex,
  findVisibleTarget,
  findVisibleTargetWithRect,
  measureMobileBottomClearance,
} from "@/components/shared/utils/tour-spotlight-utils";
import { TourSpotlightCard } from "./tour-spotlight-card";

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

  const [spotlightRect, setSpotlightRect] = React.useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [viewport, setViewport] = React.useState({ width: 1280, height: 800 });
  const [cardSize, setCardSize] = React.useState({
    width: TOOLTIP_WIDTH_DESKTOP,
    height: TOOLTIP_EST_HEIGHT,
  });
  const [mobileBottomOffset, setMobileBottomOffset] = React.useState(
    MOBILE_BOTTOM_NAV_CLEARANCE,
  );
  const cardRef = React.useRef<HTMLDivElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  const prevPathnameRef = React.useRef(pathname);
  const routeSyncRef = React.useCallback(
    (node: HTMLSpanElement | null) => {
      if (!node) return;
      if (prevPathnameRef.current !== pathname) {
        prevPathnameRef.current = pathname;
        if (isTourOpen) {
          closeTour(false);
        }
      }
    },
    [pathname, isTourOpen, closeTour],
  );

  const autoTriggerRef = React.useCallback(
    (node: HTMLSpanElement | null) => {
      if (!node || !hydrated || isTourOpen) return;
      if (
        typeof document !== "undefined" &&
        document.querySelector("dialog[open]")
      ) {
        return;
      }
      const scope = getRouteTourScope(pathname ?? "");
      if (!scope || hasSeenScope(scope)) return;

      let cancelled = false;
      let attempts = 0;
      const MAX_ATTEMPTS = 6;
      let timerId: number | undefined;

      const tryTrigger = () => {
        if (cancelled) return;
        if (
          typeof document !== "undefined" &&
          document.querySelector("dialog[open]")
        ) {
          return;
        }
        const steps = PAGE_TOURS[scope];
        const hasVisibleTarget = steps.some(
          (s) => s.target !== null && findVisibleTarget(s.target) !== null,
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
    },
    [hydrated, pathname, isTourOpen, hasSeenScope, startTour],
  );

  const steps = React.useMemo(
    () => (activeScope ? PAGE_TOURS[activeScope] : []),
    [activeScope],
  );
  const step = steps[activeStepIndex] ?? steps[0];

  const isMobile = viewport.width < 640;

  const measureCurrentTarget = React.useCallback(() => {
    if (typeof window === "undefined") return;
    const clientW = document.documentElement?.clientWidth ?? 0;
    const clientH = document.documentElement?.clientHeight ?? 0;
    const nextW =
      clientW > 0 ? Math.min(window.innerWidth, clientW) : window.innerWidth;
    const nextH =
      clientH > 0 ? Math.min(window.innerHeight, clientH) : window.innerHeight;
    setViewport((prev) =>
      prev.width === nextW && prev.height === nextH
        ? prev
        : { width: nextW, height: nextH },
    );

    const nextBottomOffset = measureMobileBottomClearance(nextH);
    setMobileBottomOffset((prev) =>
      prev === nextBottomOffset ? prev : nextBottomOffset,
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
            : { width: measuredW, height: measuredH },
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
    const nextRect = {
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
        : nextRect,
    );
  }, [isTourOpen, step]);

  const overlayMeasureRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !isTourOpen || !step) return;

      const initialFound = step.target
        ? findVisibleTargetWithRect(step.target)
        : null;
      if (
        initialFound &&
        typeof initialFound.el.scrollIntoView === "function"
      ) {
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
        window.removeEventListener("scroll", scheduleMeasure, {
          capture: true,
        });
        observer?.disconnect();
      };
    },
    [isTourOpen, step, measureCurrentTarget],
  );

  const availableSteps = React.useMemo(() => {
    if (!isTourOpen || viewport.width < 0 || viewport.height < 0) return [];
    return steps.filter(
      (s) => s.target === null || findVisibleTarget(s.target) !== null,
    );
  }, [isTourOpen, steps, viewport.width, viewport.height]);

  const nextAvailableIndex = React.useMemo(
    () =>
      isTourOpen && viewport.width >= 0 && viewport.height >= 0
        ? findNextAvailableStepIndex(steps, activeStepIndex, 1)
        : null,
    [isTourOpen, steps, activeStepIndex, viewport.width, viewport.height],
  );
  const prevAvailableIndex = React.useMemo(
    () =>
      isTourOpen && viewport.width >= 0 && viewport.height >= 0
        ? findNextAvailableStepIndex(steps, activeStepIndex, -1)
        : null,
    [isTourOpen, steps, activeStepIndex, viewport.width, viewport.height],
  );

  const isFirstStep = prevAvailableIndex === null;
  const isLastStep = nextAvailableIndex === null;

  const progressSteps =
    availableSteps.length > 0 ? availableSteps : step ? [step] : [];
  const currentProgressIndex = Math.max(
    0,
    progressSteps.findIndex((s) => s.id === step?.id),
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

  const focusRef = React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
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
  }, []);

  const keydownRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          typeof document !== "undefined" &&
          document.querySelector("dialog[open]")
        ) {
          return;
        }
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
    },
    [closeTour, handleNext, handlePrev],
  );

  const tooltipPos =
    isOverlayOpen && !isMobile && spotlightRect
      ? computeTooltipPosition(
          spotlightRect,
          step.preferredPlacement,
          viewport.width,
          viewport.height,
          cardSize.width,
          cardSize.height,
        )
      : null;

  const maxCardWidth = Math.max(0, viewport.width - VIEWPORT_MARGIN * 2);

  return (
    <>
      <span ref={routeSyncRef} hidden aria-hidden="true" />
      <span ref={autoTriggerRef} hidden aria-hidden="true" />
      {isOverlayOpen && activeScope && step && (
        <div ref={focusRef} className="contents">
          <div ref={overlayMeasureRef} className="contents">
            <div ref={keydownRef} className="contents">
              <TourSpotlightCard
                activeScope={activeScope}
                step={step}
                progressSteps={progressSteps}
                displayStepNumber={displayStepNumber}
                displayTotalSteps={displayTotalSteps}
                isFirstStep={isFirstStep}
                isLastStep={isLastStep}
                prevAvailableIndex={prevAvailableIndex}
                isMobile={isMobile}
                spotlightRect={spotlightRect}
                tooltipPos={tooltipPos}
                mobileBottomOffset={mobileBottomOffset}
                maxCardWidth={maxCardWidth}
                cardRef={cardRef}
                onClose={() => closeTour(true)}
                onPrev={handlePrev}
                onNext={handleNext}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
