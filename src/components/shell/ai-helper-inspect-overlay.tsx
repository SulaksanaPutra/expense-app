"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  captureElementPreview,
  resolveInspectTarget,
  type InspectedTargetInfo,
} from "./utils/ai-helper-inspector";

const SPOTLIGHT_PADDING = 8;
const PREVIEW_CAPTURE_TIMEOUT_MS = 800;
const CLEAR_HOVER_DELAY_MS = 120;

export interface AiHelperInspectOverlayProps {
  active: boolean;
  onSelect: (info: InspectedTargetInfo, previewDataUrl?: string | null) => void;
  onCancel: () => void;
}

function isOverlayOrHelperElement(el: Element): boolean {
  return Boolean(
    el.closest("[data-ai-inspect-overlay]") ||
    el.closest("[data-ai-inspect-wrapper]") ||
    el.closest("[data-ai-helper-root]"),
  );
}

function resolveInspectTargetFromEvent(
  event: MouseEvent,
): InspectedTargetInfo | null {
  if (
    typeof document !== "undefined" &&
    typeof document.elementsFromPoint === "function"
  ) {
    const x = event.clientX;
    const y = event.clientY;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const stack = document.elementsFromPoint(x, y);
      for (const candidate of stack) {
        if (isOverlayOrHelperElement(candidate)) continue;
        const resolved = resolveInspectTarget(candidate);
        if (resolved) return resolved;
      }
    }
  }

  const fallbackTarget = event.target instanceof Element ? event.target : null;
  if (!fallbackTarget || isOverlayOrHelperElement(fallbackTarget)) {
    return null;
  }
  return resolveInspectTarget(fallbackTarget);
}

function capturePreviewWithTimeout(el: HTMLElement): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: string | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(
      () => done(null),
      PREVIEW_CAPTURE_TIMEOUT_MS,
    );
    captureElementPreview(el).then(done, () => done(null));
  });
}

export function AiHelperInspectOverlay({
  active,
  onSelect,
  onCancel,
}: AiHelperInspectOverlayProps) {
  const [highlight, setHighlight] = React.useState<{
    top: number;
    left: number;
    width: number;
    height: number;
    label: string;
    placeBelow: boolean;
  } | null>(null);
  const [wasActive, setWasActive] = React.useState(active);
  if (wasActive !== active) {
    setWasActive(active);
    if (!active) {
      setHighlight(null);
    }
  }
  const currentTargetElRef = React.useRef<HTMLElement | null>(null);
  const clearTimerRef = React.useRef<number | null>(null);
  const rafRef = React.useRef<number | null>(null);

  const subscribeInspectListeners = React.useCallback(() => {
    const cancelClearTimer = () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
        clearTimerRef.current = null;
      }
    };

    const cancelRaf = () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    if (!active || typeof document === "undefined") {
      cancelClearTimer();
      cancelRaf();
      currentTargetElRef.current = null;
      return () => {};
    }

    let cancelled = false;
    let clickListenerAttached = false;
    let latestEvent: MouseEvent | null = null;
    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = "crosshair";

    const processMouseMove = () => {
      rafRef.current = null;
      if (cancelled || !latestEvent) return;
      const event = latestEvent;
      latestEvent = null;

      const resolved = resolveInspectTargetFromEvent(event);
      if (!resolved) {
        if (
          currentTargetElRef.current !== null &&
          clearTimerRef.current === null
        ) {
          clearTimerRef.current = window.setTimeout(() => {
            clearTimerRef.current = null;
            if (cancelled) return;
            currentTargetElRef.current = null;
            document.body.style.cursor = "crosshair";
            setHighlight(null);
          }, CLEAR_HOVER_DELAY_MS);
        } else if (currentTargetElRef.current === null) {
          document.body.style.cursor = "crosshair";
        }
        return;
      }

      cancelClearTimer();
      document.body.style.cursor = "pointer";

      if (resolved.targetEl === currentTargetElRef.current) {
        return;
      }

      currentTargetElRef.current = resolved.targetEl;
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

    const handleMouseMove = (event: MouseEvent) => {
      latestEvent = event;
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(processMouseMove);
      }
    };

    const handleClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest("#ai-helper-inspect-cancel")) {
        return;
      }
      if (target?.closest("[data-ai-helper-root]")) {
        return;
      }
      if (target?.closest("[data-ai-inspect-overlay]")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const resolved = resolveInspectTargetFromEvent(event);
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (!resolved) return;

      void capturePreviewWithTimeout(resolved.targetEl).then(
        (previewDataUrl) => {
          if (cancelled) return;
          onSelect(
            { ...resolved, previewImageDataUrl: previewDataUrl },
            previewDataUrl,
          );
        },
      );
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }
    };

    document.addEventListener("mousemove", handleMouseMove, true);
    document.addEventListener("keydown", handleKeyDown, true);

    const clickAttachTimer = window.setTimeout(() => {
      if (cancelled) return;
      clickListenerAttached = true;
      document.addEventListener("click", handleClick, true);
    }, 0);

    return () => {
      cancelled = true;
      cancelClearTimer();
      cancelRaf();
      currentTargetElRef.current = null;
      window.clearTimeout(clickAttachTimer);
      document.body.style.cursor = previousCursor;
      document.removeEventListener("mousemove", handleMouseMove, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      if (clickListenerAttached) {
        document.removeEventListener("click", handleClick, true);
      }
    };
  }, [active, onCancel, onSelect]);

  React.useSyncExternalStore(
    subscribeInspectListeners,
    () => active,
    () => false,
  );

  if (!active) return null;

  return (
    <div
      data-ai-inspect-wrapper="true"
      data-testid="ai-helper-inspect-wrapper"
      className="pointer-events-none fixed inset-0 tour-layer-backdrop"
    >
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
        className="pointer-events-auto fixed top-4 left-1/2 z-50 flex inspect-banner-max-w -translate-x-1/2 items-center gap-3 rounded-card sm:rounded-pill border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-on-surface shadow-lg"
      >
        <span className="min-w-0 leading-snug">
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
