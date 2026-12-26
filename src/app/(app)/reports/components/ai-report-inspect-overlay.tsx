"use client";

import * as React from "react";
import { Button } from "@/components/ui/button";
import {
  AI_REPORT_CLIENT_LIMITS,
  AI_REPORT_CLIENT_MESSAGES,
  type AiReportInspectedTarget,
  type AiReportInspectTargetId,
} from "@/utils/ai-report-ui-types";
import {
  captureReportElementPreview,
  resolveReportInspectTarget,
} from "@/app/(app)/reports/utils/ai-report-inspector";

const SPOTLIGHT_PADDING = 8;
const CLEAR_HOVER_DELAY_MS = 120;

export interface AiReportInspectOverlayProps {
  active: boolean;
  allowedTargetIds?: readonly AiReportInspectTargetId[];
  onSelect: (target: AiReportInspectedTarget) => void;
  onCancel: () => void;
}

function isOverlayOrReportRootElement(el: Element): boolean {
  return Boolean(
    el.closest("[data-ai-report-overlay]") ||
      el.closest("[data-ai-report-inspect-wrapper]") ||
      el.closest("[data-ai-report-root]"),
  );
}

function resolveReportInspectTargetFromEvent(
  event: MouseEvent,
  allowedTargetIds?: readonly AiReportInspectTargetId[],
): (AiReportInspectedTarget & { targetEl: HTMLElement }) | null {
  if (
    typeof document !== "undefined" &&
    typeof document.elementsFromPoint === "function"
  ) {
    const x = event.clientX;
    const y = event.clientY;
    if (Number.isFinite(x) && Number.isFinite(y)) {
      const stack = document.elementsFromPoint(x, y);
      for (const candidate of stack) {
        if (isOverlayOrReportRootElement(candidate)) continue;
        const resolved = resolveReportInspectTarget(
          candidate,
          allowedTargetIds,
        );
        if (resolved) return resolved;
      }
    }
  }

  const fallbackTarget = event.target instanceof Element ? event.target : null;
  if (!fallbackTarget || isOverlayOrReportRootElement(fallbackTarget)) {
    return null;
  }
  return resolveReportInspectTarget(fallbackTarget, allowedTargetIds);
}

function captureReportPreviewWithTimeout(
  el: HTMLElement,
): Promise<string | undefined> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (value: string | undefined) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(
      () => done(undefined),
      AI_REPORT_CLIENT_LIMITS.PREVIEW_CAPTURE_TIMEOUT_MS,
    );
    captureReportElementPreview(el).then(done, () => done(undefined));
  });
}

export function AiReportInspectOverlay({
  active,
  allowedTargetIds,
  onSelect,
  onCancel,
}: AiReportInspectOverlayProps) {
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

      const resolved = resolveReportInspectTargetFromEvent(
        event,
        allowedTargetIds,
      );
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
      if (target?.closest("#ai-report-inspect-cancel")) {
        return;
      }
      if (target?.closest("[data-ai-report-root]")) {
        return;
      }
      if (target?.closest("[data-ai-report-overlay]")) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const resolved = resolveReportInspectTargetFromEvent(
        event,
        allowedTargetIds,
      );
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      if (!resolved) return;

      const { targetEl, ...targetInfo } = resolved;
      void captureReportPreviewWithTimeout(targetEl).then((previewDataUrl) => {
        if (cancelled) return;
        onSelect({
          ...targetInfo,
          ...(previewDataUrl ? { previewImageDataUrl: previewDataUrl } : {}),
        });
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
  }, [active, allowedTargetIds, onCancel, onSelect]);

  React.useSyncExternalStore(
    subscribeInspectListeners,
    () => active,
    () => false,
  );

  if (!active) return null;

  return (
    <div
      data-ai-report-inspect-wrapper="true"
      data-testid="ai-report-inspect-wrapper"
      className="pointer-events-none fixed inset-0 tour-layer-backdrop"
    >
      {!highlight ? (
        <div
          aria-hidden="true"
          data-testid="ai-report-inspect-fallback-backdrop"
          className="fixed inset-0 bg-on-surface/40 pointer-events-none transition-opacity duration-200"
        />
      ) : (
        <div
          aria-hidden="true"
          data-testid="ai-report-inspect-cutout"
          className="tour-spotlight-transition tour-spotlight-scrim pointer-events-none fixed rounded-panel border-2 border-primary-focus"
          style={{
            top: highlight.top,
            left: highlight.left,
            width: highlight.width,
            height: highlight.height,
          }}
        >
          <span
            data-testid="ai-report-inspect-label"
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
        data-ai-report-overlay="true"
        data-testid="ai-report-inspect-banner"
        role="region"
        aria-label="Inspect report section mode"
        className="pointer-events-auto fixed inset-x-4 top-4 z-50 flex items-center justify-between gap-3 rounded-pill border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-on-surface shadow-lg sm:inset-x-auto sm:left-1/2 sm:max-w-full sm:-translate-x-1/2"
      >
        <span className="truncate">
          {AI_REPORT_CLIENT_MESSAGES.INSPECT_BANNER_TEXT}
        </span>
        <Button
          id="ai-report-inspect-cancel"
          data-testid="ai-report-inspect-cancel"
          aria-label={AI_REPORT_CLIENT_MESSAGES.INSPECT_CANCEL_LABEL}
          variant="secondary"
          size="sm"
          onClick={onCancel}
          className="shrink-0"
        >
          {AI_REPORT_CLIENT_MESSAGES.INSPECT_CANCEL_LABEL}
        </Button>
      </div>
    </div>
  );
}
