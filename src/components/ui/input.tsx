"use client";

import * as React from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/utils/cn";

export interface InputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "prefix" | "size"
> {
  label?: string;
  error?: string;
  hint?: string;
  prefix?: React.ReactNode;
  suffix?: React.ReactNode;
  shape?: "default" | "pill";
  size?: "sm" | "md";
  variant?: "default" | "bare";
  containerClassName?: string;
  fieldClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  function Input(
    {
      label,
      error,
      hint,
      prefix,
      suffix,
      shape = "pill",
      size = "md",
      variant = "default",
      id,
      className,
      containerClassName,
      fieldClassName,
      disabled,
      required,
      "aria-describedby": ariaDescribedBy,
      ...props
    },
    ref,
  ) {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const errorId = `${inputId}-error`;
    const hintId = `${inputId}-hint`;

    const [shaking, setShaking] = React.useState(false);
    const [prevError, setPrevError] = React.useState<string | undefined>(error);

    if (prevError !== error) {
      const hadError = Boolean(prevError);
      const hasError = Boolean(error);
      setPrevError(error);
      if (!hadError && hasError) {
        setShaking(true);
      } else if (!hasError) {
        setShaking(false);
      }
    }

    const describedBy =
      [error ? errorId : null, hint && !error ? hintId : null, ariaDescribedBy]
        .filter(Boolean)
        .join(" ") || undefined;

    return (
      <div className={cn("flex flex-col gap-1.5", containerClassName)}>
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-semibold tracking-wide text-on-surface-variant"
          >
            {label}
            {required && (
              <span className="ml-0.5 text-danger" aria-hidden="true">
                *
              </span>
            )}
          </label>
        )}
        <div
          onAnimationEnd={() => setShaking(false)}
          className={cn(
            "flex items-center motion-transition-field",
            size === "sm" ? "h-8 gap-1.5" : "h-11 gap-2",
            variant === "bare"
              ? "border-0 bg-transparent px-1"
              : cn(
                  "border bg-canvas",
                  shape === "pill"
                    ? size === "sm"
                      ? "rounded-pill px-2.5"
                      : "rounded-pill px-4"
                    : size === "sm"
                      ? "rounded-md px-2.5"
                      : "rounded-md px-3.5",
                  error
                    ? "border-danger field-focus-ring-error"
                    : "border-hairline field-focus-ring",
                ),
            disabled &&
              (variant === "bare"
                ? "opacity-65 cursor-not-allowed"
                : "bg-surface-container-low opacity-65 cursor-not-allowed"),
            shaking && "motion-input-shake",
            fieldClassName,
          )}
        >
          {prefix && (
            <span className="inline-flex shrink-0 items-center text-sm text-outline">
              {prefix}
            </span>
          )}
          <input
            ref={ref}
            id={inputId}
            disabled={disabled}
            required={required}
            aria-invalid={error ? "true" : undefined}
            aria-describedby={describedBy}
            className={cn(
              "w-full min-w-0 bg-transparent text-sm text-on-surface placeholder:text-outline focus:outline-none disabled:cursor-not-allowed",
              className,
            )}
            {...props}
          />
          {suffix && (
            <span className="inline-flex shrink-0 items-center text-sm text-outline">
              {suffix}
            </span>
          )}
        </div>
        {hint && !error && (
          <p id={hintId} className="text-xs text-outline">
            {hint}
          </p>
        )}
        {error && (
          <p
            id={errorId}
            role="alert"
            className="text-xs font-medium text-danger"
          >
            {error}
          </p>
        )}
      </div>
    );
  },
);

export interface SearchInputProps extends Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  "type" | "size"
> {
  label?: string;
  shortcut?: string;
  size?: "sm" | "md";
  onClear?: () => void;
  containerClassName?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  function SearchInput(
    {
      label,
      shortcut,
      size = "md",
      onClear,
      value,
      onChange,
      onKeyDown,
      placeholder = "Search...",
      id,
      className,
      containerClassName,
      disabled,
      ...props
    },
    ref,
  ) {
    const generatedId = React.useId();
    const inputId = id ?? generatedId;
    const hasValue =
      typeof value === "string"
        ? value.length > 0
        : typeof value === "number"
          ? true
          : false;

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape" && hasValue && onClear) {
        e.preventDefault();
        onClear();
      }
      onKeyDown?.(e);
    };

    return (
      <div className={cn("flex flex-col gap-1.5", containerClassName)}>
        {label && (
          <label
            htmlFor={inputId}
            className="text-xs font-semibold tracking-wide text-on-surface-variant"
          >
            {label}
          </label>
        )}
        <div
          className={cn(
            "flex items-center gap-2.5 rounded-pill border border-hairline bg-surface-container-low px-4 motion-transition-field",
            size === "sm" ? "h-9" : "h-11",
            "focus-within:bg-canvas field-focus-ring",
            disabled && "opacity-60 cursor-not-allowed",
          )}
        >
          <Search
            className="h-4 w-4 shrink-0 text-outline"
            aria-hidden="true"
          />
          <input
            ref={ref}
            id={inputId}
            type="search"
            value={value}
            onChange={onChange}
            onKeyDown={handleKeyDown}
            disabled={disabled}
            placeholder={placeholder}
            aria-label={
              props["aria-label"] ?? (label ? undefined : placeholder)
            }
            className={cn(
              "w-full min-w-0 bg-transparent text-body-sm text-on-surface placeholder:text-outline focus:outline-none disabled:cursor-not-allowed [&::-webkit-search-cancel-button]:appearance-none",
              className,
            )}
            {...props}
          />
          {hasValue && onClear && (
            <button
              id={`${inputId}-clear`}
              type="button"
              onClick={onClear}
              aria-label="Clear search"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-outline hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary-focus"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
          {!hasValue && shortcut && (
            <kbd className="inline-flex shrink-0 items-center rounded-xs border border-hairline bg-canvas px-1.5 py-0.5 font-sans text-label-sm font-medium text-outline">
              {shortcut}
            </kbd>
          )}
        </div>
      </div>
    );
  },
);
