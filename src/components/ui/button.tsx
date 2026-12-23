"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/utils/cn";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?:
    | "primary"
    | "secondary"
    | "danger-soft"
    | "danger-subtle"
    | "danger"
    | "danger-ghost"
    | "ghost"
    | "icon-circle"
    | "primary-icon-circle";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<NonNullable<ButtonProps["variant"]>, string> = {
  primary:
    "rounded-pill bg-primary text-on-primary hover:bg-primary-focus border border-transparent shadow-xs",
  secondary:
    "rounded-pill bg-canvas text-on-surface border border-hairline hover:bg-surface-pearl",
  "danger-soft":
    "rounded-pill bg-red-50 text-red-700 border border-red-200 hover:bg-red-100",
  "danger-subtle":
    "rounded-pill bg-red-50 text-danger border border-transparent hover:bg-red-100",
  danger:
    "rounded-pill bg-danger text-on-error border border-transparent hover:bg-red-700",
  "danger-ghost":
    "rounded-pill bg-transparent text-on-surface-variant border border-transparent hover:bg-red-50 hover:text-danger",
  ghost:
    "rounded-pill bg-transparent text-on-surface-variant border border-transparent hover:bg-surface-container-low hover:text-on-surface",
  "icon-circle":
    "rounded-full bg-canvas text-on-surface border border-hairline hover:bg-surface-container-low p-0",
  "primary-icon-circle":
    "rounded-full bg-primary text-on-primary border border-transparent shadow-xs hover:bg-primary-focus p-0",
};

const SIZE_CLASSES: Record<NonNullable<ButtonProps["size"]>, string> = {
  sm: "h-8 px-3.5 text-body-sm gap-1.5",
  md: "h-10 px-5 text-sm gap-2",
  lg: "h-11 px-6 text-headline-sm gap-2",
};

const ICON_CIRCLE_SIZE_CLASSES: Record<
  NonNullable<ButtonProps["size"]>,
  string
> = {
  sm: "h-9 w-9",
  md: "h-10 w-10",
  lg: "h-11 w-11",
};

const DISPLAY_OVERRIDE_RE =
  /(?:^|\s)(?:hidden|block|flex|grid|inline-block|inline-flex|inline)(?=\s|$)/;

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      size = "md",
      loading = false,
      disabled = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      type = "button",
      className,
      children,
      ...props
    },
    ref,
  ) {
    const isDisabled = disabled || loading;
    const hasDisplayOverride =
      typeof className === "string" && DISPLAY_OVERRIDE_RE.test(className);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading ? "true" : undefined}
        className={cn(
          !hasDisplayOverride && "inline-flex",
          "items-center justify-center font-medium leading-none motion-transition-interactive select-none whitespace-nowrap",
          "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
          "motion-press",
          !isDisabled && "cursor-pointer",
          isDisabled && "opacity-50 cursor-not-allowed",
          VARIANT_CLASSES[variant],
          variant === "icon-circle" || variant === "primary-icon-circle"
            ? ICON_CIRCLE_SIZE_CLASSES[size]
            : SIZE_CLASSES[size],
          fullWidth && "w-full",
          className,
        )}
        {...props}
      >
        {loading ? (
          <Loader2
            className="h-4 w-4 shrink-0 animate-spin"
            aria-hidden="true"
          />
        ) : (
          leftIcon && (
            <span
              className="inline-flex shrink-0 items-center"
              aria-hidden="true"
            >
              {leftIcon}
            </span>
          )
        )}
        {children}
        {!loading && rightIcon && (
          <span
            className="inline-flex shrink-0 items-center"
            aria-hidden="true"
          >
            {rightIcon}
          </span>
        )}
      </button>
    );
  },
);
