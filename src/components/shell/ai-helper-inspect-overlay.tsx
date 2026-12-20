"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  captureElementPreview,
  resolveInspectTarget,
  type InspectedTargetInfo,
} from "./utils/ai-helper-inspector";

const SPOTLIGHT_PADDING = 8;

export interface AiHelperInspectOverlayProps {
  active: boolean;
  onSelect: (info: InspectedTargetInfo, previewDataUrl?: string | null) => void;
  onCancel: () => void;
}

interface SpotlightHighlight {
  top: number;
  left: number;
  width: number;
  height: number;
  label: string;
  placeBelow: boolean;
}

export function AiHelperInspectOverlay({
  active,
  onSelect,
  onCancel,
}: AiHelperInspectOverlayProps) {
  const [highlight, setHighlight] = React.useState<SpotlightHighlight | null>(null);

  React.useEffect(() => {
    if (!active) {
      setHighlight(null);
      return;
    }

    const handleMouseMove = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const resolved = resolveInspectTarget(target);
      if (!resolved) {
        setHighlight(null);
        return;
      }
      const r = resolved.targetEl.getBoundingClientRect();
      const top = Math.max(4, Math.round(r.top - SPOTLIGHT_PADDING));
      const left = Math.max(4, Math.round(r.left - SPOTLIGHT_PADDING));
      const width = Math.max(0, Math.round(r.width + SPOTLIGHT_PADDING * 2));
      const height = Math.max(0, Math.round(r.height + SPOTLIGHT_PADDING * 2));
      setHighlight({
        top,
        left,
        width,
        height,
        label: resolved.label,
        placeBelow: top < 44,
      });
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("#ai-helper-inspect-cancel")) {
        return;
      }
      if (target?.closest("[data-ai-inspect-overlay]")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      const resolved = resolveInspectTarget(target);
      if (!resolved) return;

      void captureElementPreview(resolved.targetEl).then((previewDataUrl) => {
        onSelect({ ...resolved, previewImageDataUrl: previewDataUrl }, previewDataUrl);
      });
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };

    document.addEventListener("mousemove", handleMouseMove, true);
    document.addEventListener("click", handleClick, true);
    document.addEventListener("keydown", handleKeyDown, true);

    return () => {
      document.removeEventListener("mousemove", handleMouseMove, true);
      document.removeEventListener("click", handleClick, true);
      document.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [active, onCancel, onSelect]);

  if (!active) return null;

  return (
    <div className="fixed inset-0 tour-layer-backdrop">
      {!highlight ? (
        <div
          aria-hidden="true"
          data-testid="ai-helper-inspect-fallback-backdrop"
          className="fixed inset-0 bg-on-surface/40 pointer-events-none transition-opacity duration-200"
        />
      ) : (
        <div
          aria-hidden="true"
          data-testid="ai-helper-inspect-cutout"
          className="tour-spotlight-transition tour-spotlight-scrim pointer-events-none fixed rounded-panel border-2 border-primary-focus"
          style={{
            top: highlight.top,
            left: highlight.left,
            width: highlight.width,
            height: highlight.height,
          }}
        >
          <span
            data-testid="ai-helper-inspect-label"
            className={
              highlight.placeBelow
                ? "absolute left-0 top-full mt-2 inline-block whitespace-nowrap rounded-pill bg-primary px-2.5 py-0.5 text-label-sm font-medium text-on-primary shadow-sm"
                : "absolute bottom-full left-0 mb-2 inline-block whitespace-nowrap rounded-pill bg-primary px-2.5 py-0.5 text-label-sm font-medium text-on-primary shadow-sm"
            }
          >
            {highlight.label}
          </span>
        </div>
      )}

      <div
        data-ai-inspect-overlay="true"
        data-testid="ai-helper-inspect-banner"
        role="region"
        aria-label="Click to explain mode"
        className="pointer-events-auto fixed top-4 left-1/2 z-50 flex max-w-full -translate-x-1/2 items-center gap-3 rounded-pill border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-on-surface shadow-lg"
      >
        <span className="truncate">
          Hover and click any highlighted section to learn what it does
        </span>
        <Button
          id="ai-helper-inspect-cancel"
          data-testid="ai-helper-inspect-cancel"
          aria-label="Cancel inspect mode"
          variant="secondary"
          size="sm"
          onClick={onCancel}
          className="shrink-0"
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
