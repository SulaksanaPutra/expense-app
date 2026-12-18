"use client";

import * as React from "react";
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
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import type { PAGE_TOURS } from "@/components/shared/utils/tour-steps";

const TONE_STYLES: Record<
  (typeof PAGE_TOURS)[keyof typeof PAGE_TOURS][number]["tone"],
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
  name: (typeof PAGE_TOURS)[keyof typeof PAGE_TOURS][number]["icon"];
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

export interface TourSpotlightCardProps {
  activeScope: string;
  step: (typeof PAGE_TOURS)[keyof typeof PAGE_TOURS][number];
  progressSteps: readonly (typeof PAGE_TOURS)[keyof typeof PAGE_TOURS][number][];
  displayStepNumber: number;
  displayTotalSteps: number;
  isFirstStep: boolean;
  isLastStep: boolean;
  prevAvailableIndex: number | null;
  isMobile: boolean;
  spotlightRect: {
    top: number;
    left: number;
    width: number;
    height: number;
  } | null;
  tooltipPos: { top: number; left: number } | null;
  mobileBottomOffset: number;
  maxCardWidth: number;
  cardRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}

export function TourSpotlightCard({
  activeScope,
  step,
  progressSteps,
  displayStepNumber,
  displayTotalSteps,
  isFirstStep,
  isLastStep,
  prevAvailableIndex,
  isMobile,
  spotlightRect,
  tooltipPos,
  mobileBottomOffset,
  maxCardWidth,
  cardRef,
  onClose,
  onPrev,
  onNext,
}: TourSpotlightCardProps) {
  const toneStyle = TONE_STYLES[step.tone];
  const formattedEyebrow = step.eyebrow.replace(
    /\d+\s+OF\s+\d+/i,
    `${displayStepNumber} OF ${displayTotalSteps}`,
  );

  return (
    <div
      data-testid="tour-spotlight-overlay"
      data-scope={activeScope}
      className="fixed inset-0 tour-layer-backdrop"
    >
      {!spotlightRect && (
        <div
          id="tour-spotlight-backdrop"
          data-testid="tour-backdrop"
          aria-label="Close product tour"
          onClick={onClose}
          className="fixed inset-0 bg-on-surface/40 backdrop-blur-xs transition-opacity duration-200"
        />
      )}

      {spotlightRect && (
        <>
          <div
            id="tour-spotlight-scrim-backdrop"
            aria-label="Close product tour"
            onClick={onClose}
            className="fixed inset-0"
            aria-hidden="true"
          />
          <div
            data-testid="tour-spotlight-cutout"
            aria-hidden="true"
            className="tour-spotlight-transition tour-spotlight-scrim pointer-events-none fixed rounded-panel border-2 border-primary-focus"
            style={{
              top: spotlightRect.top,
              left: spotlightRect.left,
              width: spotlightRect.width,
              height: spotlightRect.height,
            }}
          />
        </>
      )}

      <div
        ref={cardRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={step.title}
        aria-describedby="tour-spotlight-description"
        data-testid="tour-tooltip-card"
        data-placement={
          isMobile ? "mobile-dock" : spotlightRect ? "anchored" : "centered"
        }
        className={cn(
          "tour-card-enter fixed tour-layer-card overflow-hidden rounded-card border border-hairline bg-canvas text-on-surface surface-tour-shadow",
          !spotlightRect &&
            "left-1/2 top-1/2 dialog-shell-width max-w-md -translate-x-1/2 -translate-y-1/2",
          spotlightRect && isMobile && "inset-x-3 max-w-none",
          spotlightRect &&
            !isMobile &&
            "tour-card-width tour-spotlight-transition",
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

          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-label-sm font-semibold uppercase tracking-wider",
                toneStyle.eyebrow,
              )}
            >
              {formattedEyebrow}
            </span>
            <Button
              id="tour-spotlight-close-btn"
              type="button"
              variant="icon-circle"
              size="sm"
              onClick={onClose}
              aria-label="Close product tour"
              className="h-9 w-9 min-h-9 min-w-9 shrink-0 border-transparent bg-surface text-outline hover:bg-surface-container-high hover:text-on-surface"
            >
              <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            </Button>
          </div>

          <div className="mt-3 flex items-start gap-3.5">
            <span
              className={cn(
                "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                toneStyle.iconTile,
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
                      isActive
                        ? cn("w-5", toneStyle.pillActive)
                        : "w-1.5 bg-hairline",
                    )}
                  />
                );
              })}
            </div>
            <span className="text-label-sm font-medium tabular-nums text-outline">
              {displayStepNumber} / {displayTotalSteps}
            </span>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-divider-soft pt-3.5">
            {isFirstStep ? (
              <Button
                id="tour-spotlight-skip-btn"
                type="button"
                variant="ghost"
                size="sm"
                onClick={onClose}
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
                onClick={onPrev}
                disabled={prevAvailableIndex === null}
              >
                <ArrowLeft
                  className="h-3.5 w-3.5"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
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
                  onClick={onClose}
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
                aria-label={isLastStep ? "Done" : "Next"}
                onClick={onNext}
              >
                {isLastStep ? (
                  <>
                    Done
                    <Check
                      className="h-3.5 w-3.5"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </>
                ) : (
                  <>
                    Next
                    <ArrowRight
                      className="h-3.5 w-3.5"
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
    </div>
  );
}
