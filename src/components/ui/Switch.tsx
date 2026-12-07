"use client";

import * as React from "react";
import { cn } from "@/utils/cn";

export type SwitchTone = "success" | "primary";
export type SwitchSize = "sm" | "md";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  disabledReason?: string;
  tone?: SwitchTone;
  size?: SwitchSize;
  id?: string;
  name?: string;
  className?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

export function Switch({
  checked,
  onCheckedChange,
  label,
  description,
  disabled = false,
  disabledReason,
  tone = "success",
  size = "md",
  id,
  className,
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}: SwitchProps) {
  const generatedId = React.useId();
  const switchId = id ?? generatedId;
  const labelId = `${switchId}-label`;
  const descId = `${switchId}-desc`;
  const reasonId = `${switchId}-reason`;

  const toggle = () => {
    if (disabled) return;
    onCheckedChange(!checked);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      toggle();
    }
  };

  const activeTrackClass =
    tone === "primary" ? "bg-primary" : "bg-success";

  const trackDimensions =
    size === "sm" ? "h-5 w-9" : "h-6 w-11";
  const thumbDimensions =
    size === "sm" ? "h-4 w-4" : "h-5 w-5";
  const thumbTranslate =
    size === "sm"
      ? checked
        ? "translate-x-4"
        : "translate-x-0.5"
      : checked
        ? "translate-x-5"
        : "translate-x-0.5";

  const describedBy = [
    description ? descId : null,
    disabled && disabledReason ? reasonId : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={cn("inline-flex items-center justify-between gap-3", className)}>
      {(label || description) && (
        <div className="flex flex-col">
          {label && (
            <label
              id={labelId}
              htmlFor={switchId}
              className={cn(
                "text-sm font-medium text-on-surface select-none",
                disabled ? "opacity-60 cursor-not-allowed" : "cursor-pointer",
              )}
            >
              {label}
            </label>
          )}
          {description && (
            <span id={descId} className="text-xs text-outline">
              {description}
            </span>
          )}
          {disabled && disabledReason && (
            <span id={reasonId} className="text-label-sm text-outline">
              {disabledReason}
            </span>
          )}
        </div>
      )}
      <button
        id={switchId}
        data-testid={dataTestId}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={!label ? ariaLabel : undefined}
        aria-labelledby={label ? labelId : undefined}
        aria-describedby={describedBy || undefined}
        disabled={disabled}
        title={disabled && disabledReason ? disabledReason : undefined}
        onClick={toggle}
        onKeyDown={handleKeyDown}
        className={cn(
          "relative inline-flex shrink-0 items-center rounded-full motion-switch-track",
          "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
          trackDimensions,
          checked ? activeTrackClass : "bg-surface-chip-translucent",
          disabled ? "opacity-50 cursor-not-allowed" : "group cursor-pointer",
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none inline-block rounded-full motion-switch-thumb",
            thumbDimensions,
            thumbTranslate,
          )}
        >
          <span
            className={cn(
              "motion-switch-thumb-inner",
              checked
                ? "motion-switch-thumb-checked"
                : "motion-switch-thumb-unchecked",
            )}
          />
        </span>
      </button>
    </div>
  );
}
