"use client";

import * as React from "react";
import { getVisibleFocusableElements } from "@/utils/dom";
import { useOnboarding } from "@/components/shared/onboarding-context";
import { MODAL_GUIDES } from "@/components/shared/utils/tour-steps";
import {
  AUTO_OPEN_MAX_ATTEMPTS,
  AUTO_OPEN_RETRY_MS,
  SPOTLIGHT_PADDING,
  computePopoverPosition,
  findModalTourTarget,
  getVisibleTargetRect,
} from "@/components/shared/utils/modal-inline-guide-utils";
import { ModalInlineGuideCard } from "./modal-inline-guide-card";

export {
  ModalGuideReplayButton,
  type ModalGuideReplayButtonProps,
} from "./modal-inline-guide-card";

export interface ModalInlineGuideProps {
  scope: keyof typeof MODAL_GUIDES;
  open: boolean;
  activeSection?: string | null;
  onActiveSectionChange?: (sectionId: string | null) => void;
  replayEpoch?: number;
  className?: string;
}

export function ModalInlineGuide({
  scope,
  open,
  onActiveSectionChange,
  replayEpoch = 0,
  className,
}: ModalInlineGuideProps) {
  const { hydrated, hasSeenScope, markScopeSeen } = useOnboarding();
  const steps = MODAL_GUIDES[scope];

  const [isGuideOpen, setIsGuideOpen] = React.useState(false);
  const [stepIndex, setStepIndex] = React.useState(0);
  const [spotlightRect, setSpotlightRect] = React.useState<{
    top: number;
    left: number;
    width: number;
    height: number;
  } | null>(null);
  const [viewport, setViewport] = React.useState({ width: 1280, height: 800 });
  const [prevOpen, setPrevOpen] = React.useState(open);
  const [prevReplayEpoch, setPrevReplayEpoch] = React.useState(replayEpoch);

  if (prevOpen !== open) {
    setPrevOpen(open);
    if (!open) {
      setIsGuideOpen(false);
      setSpotlightRect(null);
    }
  }

  if (prevReplayEpoch !== replayEpoch) {
    const replayTriggered = open && replayEpoch > 0;
    setPrevReplayEpoch(replayEpoch);
    if (replayTriggered) {
      setStepIndex(0);
      setIsGuideOpen(true);
    }
  }

  const autoCheckedForOpenRef = React.useRef(false);
  const prevScopeRef = React.useRef(scope);
  const cardRef = React.useRef<HTMLDivElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  const autoOpenRef = React.useCallback(
    (node: HTMLSpanElement | null) => {
      if (!node) return;
      if (prevScopeRef.current !== scope) {
        prevScopeRef.current = scope;
        autoCheckedForOpenRef.current = false;
      }

      if (!open) {
        autoCheckedForOpenRef.current = false;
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
        const hasVisible = steps.some(
          (s) => getVisibleTargetRect(findModalTourTarget(s.sectionId)) !== null,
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
    },
    [open, hydrated, scope, hasSeenScope, steps],
  );

  const sectionSyncRef = React.useCallback(
    (node: HTMLSpanElement | null) => {
      if (!node) return;
      if (open && isGuideOpen) {
        const current = steps[stepIndex] ?? steps[0];
        onActiveSectionChange?.(current?.sectionId ?? null);
      } else {
        onActiveSectionChange?.(null);
      }
    },
    [open, isGuideOpen, stepIndex, steps, onActiveSectionChange],
  );

  const currentStep = steps[stepIndex] ?? steps[0];

  const measureCurrentTarget = React.useCallback(() => {
    if (typeof window === "undefined") return;
    const nextW = window.innerWidth;
    const nextH = window.innerHeight;
    setViewport((prev) =>
      prev.width === nextW && prev.height === nextH
        ? prev
        : { width: nextW, height: nextH },
    );

    if (!open || !isGuideOpen || !currentStep) {
      setSpotlightRect((prev) => (prev === null ? prev : null));
      return;
    }

    const el = findModalTourTarget(currentStep.sectionId);
    const r = getVisibleTargetRect(el);
    if (!r) {
      setSpotlightRect((prev) => (prev === null ? prev : null));
      return;
    }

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
  }, [open, isGuideOpen, currentStep]);

  const overlayMeasureRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node || !open || !isGuideOpen || !currentStep) return;

      const el = findModalTourTarget(currentStep.sectionId);
      const initialRect = getVisibleTargetRect(el);
      if (el && initialRect && typeof el.scrollIntoView === "function") {
        const prefersReducedMotion =
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        const scrollBehavior: ScrollBehavior = prefersReducedMotion
          ? "auto"
          : "smooth";
        const scrollContainer = el.closest<HTMLElement>(".dialog-body-scroll");
        if (scrollContainer) {
          const cr = scrollContainer.getBoundingClientRect();
          const inContainerView =
            initialRect.top >= cr.top + 16 &&
            initialRect.bottom <= cr.bottom - 16;
          if (!inContainerView) {
            el.scrollIntoView({ behavior: scrollBehavior, block: "center" });
          }
        } else {
          const inView =
            initialRect.top >= 48 &&
            initialRect.bottom <= window.innerHeight - 48;
          if (!inView) {
            el.scrollIntoView({ behavior: scrollBehavior, block: "center" });
          }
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
      if (typeof ResizeObserver !== "undefined" && el) {
        observer = new ResizeObserver(scheduleMeasure);
        observer.observe(el);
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
    [open, isGuideOpen, currentStep, measureCurrentTarget],
  );

  const dismissGuide = React.useCallback(() => {
    setIsGuideOpen(false);
    markScopeSeen(scope);
    onActiveSectionChange?.(null);
  }, [markScopeSeen, scope, onActiveSectionChange]);

  const isOverlayOpen = open && isGuideOpen && steps.length > 0;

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
        toRestore !== document.body &&
        typeof toRestore.focus === "function" &&
        document.contains(toRestore)
      ) {
        toRestore.focus();
      } else {
        const openDialog = document.querySelector<HTMLElement>("dialog[open]");
        const fallbackFocusables = getVisibleFocusableElements(openDialog);
        (fallbackFocusables[0] ?? openDialog)?.focus();
      }
    };
  }, []);

  const keydownRef = React.useCallback(
    (node: HTMLDivElement | null) => {
      if (!node) return;
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation?.();
          dismissGuide();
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
    },
    [dismissGuide],
  );

  const handleNext = React.useCallback(() => {
    if (stepIndex < steps.length - 1) {
      setStepIndex((prev) => prev + 1);
    } else {
      dismissGuide();
    }
  }, [stepIndex, steps.length, dismissGuide]);

  const handlePrev = React.useCallback(() => {
    setStepIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const isMobile = viewport.width < 640;
  const popoverPos =
    !isMobile && spotlightRect
      ? computePopoverPosition(spotlightRect, viewport.width, viewport.height)
      : null;

  return (
    <>
      <span ref={autoOpenRef} hidden aria-hidden="true" />
      <span ref={sectionSyncRef} hidden aria-hidden="true" />
      {isOverlayOpen && (
        <div ref={focusRef} className="contents">
          <div ref={overlayMeasureRef} className="contents">
            <div ref={keydownRef} className="contents">
              <ModalInlineGuideCard
                scope={scope}
                cardRef={cardRef}
                currentStep={currentStep}
                stepIndex={stepIndex}
                totalSteps={steps.length}
                isFirst={stepIndex === 0}
                isLast={stepIndex === steps.length - 1}
                isMobile={isMobile}
                spotlightRect={spotlightRect}
                popoverPos={popoverPos}
                className={className}
                onDismiss={dismissGuide}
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

export const ModalSpotlightOverlay = ModalInlineGuide;
