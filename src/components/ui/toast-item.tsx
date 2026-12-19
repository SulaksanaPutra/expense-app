"use client";

import * as React from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
} from "lucide-react";
import { cn } from "@/utils/cn";

export interface ToastItemProps {
  id: string;
  tone?: "info" | "warning" | "error" | "success";
  title: string;
  description?: string;
  duration?: number;
  dismissible?: boolean;
}

interface ToastProps extends ToastItemProps {
  onDismiss: (id: string) => void;
}

const TONE_MAP: Record<
  NonNullable<ToastItemProps["tone"]>,
  { accent: string; Icon: React.ComponentType<{ className?: string }> }
> = {
  info: { accent: "text-primary", Icon: Info },
  success: { accent: "text-emerald-600", Icon: CheckCircle2 },
  warning: { accent: "text-amber-600", Icon: AlertTriangle },
  error: { accent: "text-danger", Icon: AlertCircle },
};

const TOAST_EXIT_MS = 140;

export function Toast({
  id,
  tone = "info",
  title,
  description,
  duration = 5000,
  dismissible = true,
  onDismiss,
}: ToastProps) {
  const [exiting, setExiting] = React.useState(false);
  const exitingRef = React.useRef(false);
  const pausedRef = React.useRef(false);
  const autoTimerRef = React.useRef<number | null>(null);
  const exitTimerRef = React.useRef<number | null>(null);
  const { accent, Icon } = TONE_MAP[tone];
  const isError = tone === "error";

  const clearAutoTimer = React.useCallback(() => {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current);
      autoTimerRef.current = null;
    }
  }, []);

  const handleDismiss = React.useCallback(() => {
    if (exitingRef.current) return;
    clearAutoTimer();
    const shouldDismissImmediately =
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      process.env.NODE_ENV === "test" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (shouldDismissImmediately) {
      onDismiss(id);
      return;
    }
    exitingRef.current = true;
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      onDismiss(id);
    }, TOAST_EXIT_MS);
  }, [clearAutoTimer, id, onDismiss]);

  const startAutoTimer = React.useCallback(() => {
    clearAutoTimer();
    if (duration <= 0 || pausedRef.current || exitingRef.current) return;
    autoTimerRef.current = window.setTimeout(() => {
      autoTimerRef.current = null;
      handleDismiss();
    }, duration);
  }, [clearAutoTimer, duration, handleDismiss]);

  const handlePause = React.useCallback(() => {
    pausedRef.current = true;
    clearAutoTimer();
  }, [clearAutoTimer]);

  const handleResume = React.useCallback(() => {
    pausedRef.current = false;
    startAutoTimer();
  }, [startAutoTimer]);

  const toastRef = React.useCallback(() => {
    startAutoTimer();
    return () => {
      clearAutoTimer();
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, [clearAutoTimer, startAutoTimer]);

  return (
    <div
      ref={toastRef}
      id={id}
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      onMouseEnter={handlePause}
      onMouseLeave={handleResume}
      onFocus={handlePause}
      onBlur={handleResume}
      className={cn(
        exiting ? "motion-toast-out" : "motion-toast-in",
        "pointer-events-auto flex w-full max-w-sm items-start gap-3 border border-hairline bg-canvas text-on-surface shadow-lg",
        description
          ? "rounded-card p-4"
          : "rounded-pill px-4 py-2.5 items-center",
      )}
    >
      <Icon
        className={cn("mt-0.5 h-4 w-4 shrink-0", accent)}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <p className="text-body-sm font-semibold leading-snug text-on-surface">
          {title}
        </p>
        {description && (
          <p className="mt-0.5 text-xs leading-relaxed text-on-surface-variant">
            {description}
          </p>
        )}
      </div>
      {dismissible && (
        <button
          id={`${id}-close`}
          type="button"
          onClick={handleDismiss}
          aria-label="Close notification"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-outline hover:bg-surface-container-low hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
