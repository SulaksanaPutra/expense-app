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

export type ToastTone = "info" | "warning" | "error" | "success";

export interface ToastItem {
  id: string;
  tone?: ToastTone;
  title: string;
  description?: string;
  duration?: number;
  dismissible?: boolean;
}

export interface ToastProps extends ToastItem {
  onDismiss: (id: string) => void;
}

const TONE_MAP: Record<
  ToastTone,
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
  const [paused, setPaused] = React.useState(false);
  const [exiting, setExiting] = React.useState(false);
  const exitTimerRef = React.useRef<number | null>(null);
  const { accent, Icon } = TONE_MAP[tone];
  const isError = tone === "error";

  React.useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        window.clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  const handleDismiss = React.useCallback(() => {
    if (exiting) return;
    const shouldDismissImmediately =
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      process.env.NODE_ENV === "test" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (shouldDismissImmediately) {
      onDismiss(id);
      return;
    }
    setExiting(true);
    exitTimerRef.current = window.setTimeout(() => {
      exitTimerRef.current = null;
      onDismiss(id);
    }, TOAST_EXIT_MS);
  }, [exiting, id, onDismiss]);

  React.useEffect(() => {
    if (duration <= 0 || paused || exiting) return;
    const timer = window.setTimeout(() => {
      handleDismiss();
    }, duration);
    return () => window.clearTimeout(timer);
  }, [duration, exiting, handleDismiss, paused]);

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      className={cn(
        exiting ? "motion-toast-out" : "motion-toast-in",
        "pointer-events-auto flex w-full max-w-sm items-start gap-3 border border-hairline bg-canvas text-on-surface shadow-lg",
        description ? "rounded-card p-4" : "rounded-pill px-4 py-2.5 items-center",
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", accent)} aria-hidden="true" />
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

export interface ToastContainerProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
  className?: string;
}

export function ToastContainer({
  toasts,
  onDismiss,
  className,
}: ToastContainerProps) {
  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed bottom-5 left-1/2 z-50 flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2.5 px-4 sm:px-0",
        className,
      )}
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} {...toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

interface ToastContextValue {
  toasts: ToastItem[];
  pushToast: (toast: Omit<ToastItem, "id">) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = React.createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItem[]>([]);
  const counterRef = React.useRef(0);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = React.useCallback((toast: Omit<ToastItem, "id">) => {
    counterRef.current += 1;
    const id = `toast-${counterRef.current}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    return id;
  }, []);

  return (
    <ToastContext.Provider value={{ toasts, pushToast, dismissToast }}>
      {children}
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
