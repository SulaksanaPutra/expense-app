"use client";

import * as React from "react";
import { X } from "lucide-react";
import { cn } from "@/utils/cn";

export interface CloseButtonProps {
  id: string;
  ariaLabel?: string;
  onClick?: React.MouseEventHandler<HTMLButtonElement>;
  disabled?: boolean;
  className?: string;
  autoFocus?: boolean;
  title?: string;
  "data-testid"?: string;
}

export const CloseButton = React.forwardRef<
  HTMLButtonElement,
  CloseButtonProps
>(function CloseButton(
  {
    id,
    ariaLabel = "Close",
    onClick,
    disabled = false,
    className,
    autoFocus,
    title,
    "data-testid": dataTestId,
  },
  ref,
) {
  return (
    <button
      ref={ref}
      id={id}
      type="button"
      disabled={disabled}
      autoFocus={autoFocus}
      title={title}
      data-testid={dataTestId}
      onClick={onClick}
      aria-label={ariaLabel}
      className={cn(
        "inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center sm:h-9 sm:w-9 rounded-full text-on-surface-variant transition-colors hover:bg-surface-container-high hover:text-on-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
    >
      <X className="h-4 w-4 shrink-0" aria-hidden="true" />
    </button>
  );
});
