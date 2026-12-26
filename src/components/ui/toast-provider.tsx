"use client";

import * as React from "react";
import { cn } from "@/utils/cn";
import { Toast, type ToastItemProps } from "./toast-item";

interface ToastContainerProps {
  toasts: ToastItemProps[];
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
      aria-label="Toast notifications"
      aria-live="polite"
      className={cn(
        "pointer-events-none fixed top-16 sm:top-auto sm:bottom-6 left-1/2 z-50 flex w-full max-w-sm -translate-x-1/2 flex-col items-center gap-2.5 px-4 sm:px-0 md:top-20 md:right-6 md:bottom-auto md:left-auto md:translate-x-0 md:items-end lg:right-8",
        className,
      )}
    >
      {toasts.map((toast) => (
        <Toast key={toast.id} {...toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

const ToastContext = React.createContext<{
  toasts: ToastItemProps[];
  pushToast: (toast: Omit<ToastItemProps, "id">) => string;
  dismissToast: (id: string) => void;
} | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastItemProps[]>([]);
  const counterRef = React.useRef(0);

  const dismissToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const pushToast = React.useCallback((toast: Omit<ToastItemProps, "id">) => {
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

export function useOptionalToast() {
  return React.useContext(ToastContext);
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within a ToastProvider");
  }
  return ctx;
}
