"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, Check, Lightbulb } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CloseButton } from "@/components/ui/close-button";
import { cn } from "@/utils/cn";
import { MODAL_GUIDES } from "@/components/shared/utils/tour-steps";

export interface ModalInlineGuideCardProps {
  scope: keyof typeof MODAL_GUIDES;
  cardRef: React.RefObject<HTMLDivElement | null>;
  currentStep: {
    eyebrow: string;
    title: string;
    description: string;
  };
  stepIndex: number;
  totalSteps: number;
  isFirst: boolean;
  isLast: boolean;
  isMobile: boolean;
  spotlightRect: {
    top: number;
    left: number;
    width: number;
    height: number;
  } | null;
  popoverPos: { top: number; left: number } | null;
  className?: string;
  onDismiss: () => void;
  onPrev: () => void;
  onNext: () => void;
}

function subscribeVisualViewport(onStoreChange: () => void) {
  if (typeof window === "undefined" || !window.visualViewport) {
    return () => {};
  }
  const vv = window.visualViewport;
  vv.addEventListener("resize", onStoreChange);
  return () => {
    vv.removeEventListener("resize", onStoreChange);
  };
}

function getIsKeyboardOpen() {
  if (typeof window === "undefined" || !window.visualViewport) {
    return false;
  }
  return window.visualViewport.height < 480;
}

export function ModalInlineGuideCard({
  scope,
  cardRef,
  currentStep,
  stepIndex,
  totalSteps,
  isFirst,
  isLast,
  isMobile,
  spotlightRect,
  popoverPos,
  className,
  onDismiss,
  onPrev,
  onNext,
}: ModalInlineGuideCardProps) {
  const isKeyboardOpen = React.useSyncExternalStore(
    subscribeVisualViewport,
    getIsKeyboardOpen,
    () => false,
  );

  if (isMobile && isKeyboardOpen) {
    return null;
  }

  return (
    <div
      id={`modal-spotlight-overlay-${scope}`}
      data-testid={`modal-spotlight-overlay-${scope}`}
      aria-label="Quick guide overlay"
      className="fixed inset-0 tour-layer-backdrop"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        id={`modal-guide-backdrop-${scope}`}
        data-testid={`modal-guide-backdrop-${scope}`}
        aria-label="Close quick guide overlay"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss();
        }}
        className={cn(
          "fixed inset-0 cursor-pointer border-0 p-0",
          spotlightRect
            ? "bg-transparent"
            : "bg-on-surface/35 backdrop-blur-xs",
        )}
      />

      {spotlightRect && (
        <div
          data-testid={`modal-guide-spotlight-${scope}`}
          aria-hidden="true"
          className="tour-spotlight-transition tour-spotlight-scrim-soft pointer-events-none fixed rounded-panel border-2 border-primary-focus"
          style={{
            top: spotlightRect.top,
            left: spotlightRect.left,
            width: spotlightRect.width,
            height: spotlightRect.height,
          }}
        />
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        role="region"
        aria-label="Quick guide"
        data-testid={`modal-inline-guide-${scope}`}
        data-placement={
          isMobile ? "mobile-dock" : spotlightRect ? "anchored" : "centered"
        }
        className={cn(
          "tour-card-enter fixed tour-layer-card rounded-card border border-hairline bg-canvas p-4 text-on-surface surface-tour-shadow",
          isMobile
            ? "inset-x-3 bottom-4 max-w-none"
            : cn(
                "modal-tour-card-width",
                spotlightRect && "tour-spotlight-transition",
                !spotlightRect &&
                  "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2",
              ),
          className,
        )}
        style={
          !isMobile && spotlightRect && popoverPos
            ? {
                top: popoverPos.top,
                left: popoverPos.left,
              }
            : undefined
        }
      >
        <div className="sr-only" aria-live="polite" aria-atomic="true">
          {`Step ${stepIndex + 1} of ${totalSteps}: ${currentStep.title}`}
        </div>

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-label-sm font-semibold uppercase tracking-wider text-primary">
              {currentStep.eyebrow}
            </p>
            <h3 className="mt-1 text-sm font-semibold leading-snug text-on-surface">
              {currentStep.title}
            </h3>
            <p className="mt-1 text-body-sm leading-relaxed text-on-surface-variant">
              {currentStep.description}
            </p>
          </div>
          <CloseButton
            id={`modal-guide-${scope}-dismiss-btn`}
            onClick={onDismiss}
            ariaLabel="Dismiss quick guide"
          />
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-divider-soft pt-2.5">
          <span className="text-label-sm font-medium tabular-nums text-outline">
            {stepIndex + 1} / {totalSteps}
          </span>

          <div className="flex items-center gap-1.5">
            {!isLast && (
              <Button
                id={`modal-guide-${scope}-skip-btn`}
                type="button"
                variant="ghost"
                size="sm"
                onClick={onDismiss}
                className="h-11 px-2.5 text-xs sm:h-8"
              >
                Skip
              </Button>
            )}
            {!isFirst && (
              <Button
                id={`modal-guide-${scope}-back-btn`}
                type="button"
                variant="secondary"
                size="sm"
                onClick={onPrev}
                className="h-11 px-2.5 text-xs sm:h-8"
              >
                <ArrowLeft
                  className="h-3 w-3"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Back
              </Button>
            )}
            <Button
              id={`modal-guide-${scope}-next-btn`}
              type="button"
              variant="primary"
              size="sm"
              aria-label={isLast ? "Got it" : "Next"}
              onClick={onNext}
              className="h-11 px-3 text-xs sm:h-8"
            >
              {isLast ? (
                <>
                  Got it
                  <Check
                    className="h-3 w-3"
                    strokeWidth={2}
                    aria-hidden="true"
                  />
                </>
              ) : (
                <>
                  Next
                  <ArrowRight
                    className="h-3 w-3"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

export interface ModalGuideReplayButtonProps {
  onClick: () => void;
  scope?: keyof typeof MODAL_GUIDES;
  id?: string;
  label?: string;
  className?: string;
}

export function ModalGuideReplayButton({
  onClick,
  scope,
  id,
  label = "Show quick guide",
  className,
}: ModalGuideReplayButtonProps) {
  return (
    <button
      id={
        id ??
        (scope ? `modal-guide-${scope}-replay-btn` : "modal-guide-replay-btn")
      }
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-low text-outline transition-colors hover-info-tint hover:text-primary focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 sm:h-9 sm:w-9",
        className,
      )}
    >
      <Lightbulb className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}
