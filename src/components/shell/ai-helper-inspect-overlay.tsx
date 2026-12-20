"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  resolveInspectTarget,
  type InspectedTargetInfo,
} from "./utils/ai-helper-inspector";

export interface AiHelperInspectOverlayProps {
  active: boolean;
  onSelect: (info: InspectedTargetInfo) => void;
  onCancel: () => void;
}

interface HighlightBox {
  top: number;
  left: number;
  width: number;
  height: number;
  label: string;
}

export function AiHelperInspectOverlay({
  active,
  onSelect,
  onCancel,
}: AiHelperInspectOverlayProps) {
  const [highlight, setHighlight] = React.useState<HighlightBox | null>(null);

  React.useEffect(() => {
    if (!active) return;

    const handleMouseMove = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      const resolved = resolveInspectTarget(target);
      if (!resolved) {
        setHighlight(null);
        return;
      }
      const rect = resolved.targetEl.getBoundingClientRect();
      setHighlight({
        top: Math.max(2, Math.round(rect.top - 2)),
        left: Math.max(2, Math.round(rect.left - 2)),
        width: Math.max(0, Math.round(rect.width + 4)),
        height: Math.max(0, Math.round(rect.height + 4)),
        label: resolved.label,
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
      if (resolved) {
        onSelect(resolved);
      } else {
        onSelect({
          targetEl: document.body,
          label: "Page Overview",
          kind: "section",
        });
      }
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
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-50 bg-black/40"
      />

      {highlight ? (
        <div
          aria-hidden="true"
          data-testid="ai-helper-inspect-highlight"
          className="pointer-events-none fixed z-50 rounded-md ring-2 ring-primary ring-offset-2"
          style={{
            top: `${highlight.top}px`,
            left: `${highlight.left}px`,
            width: `${highlight.width}px`,
            height: `${highlight.height}px`,
          }}
        >
          <span
            className="inline-block rounded-pill bg-primary px-2.5 py-0.5 text-label-sm font-medium text-on-primary shadow-sm"
            style={{ transform: "translateY(-115%)" }}
          >
            {highlight.label}
          </span>
        </div>
      ) : null}

      <div
        data-ai-inspect-overlay="true"
        data-testid="ai-helper-inspect-banner"
        role="region"
        aria-label="Click to explain mode"
        className="pointer-events-auto fixed top-4 left-1/2 z-50 flex max-w-full -translate-x-1/2 items-center gap-3 rounded-pill border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-on-surface shadow-lg"
      >
        <span className="truncate">Hover and click any section to learn what it does</span>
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
    </>
  );
}
