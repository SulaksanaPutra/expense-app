"use client";

import * as React from "react";
import { Coffee, Home, MoreHorizontal, Send, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";
import type { GroupResource } from "@/dto/groups";

const CATEGORY_OPTIONS: Array<{
  value: GroupResource["category"];
  label: string;
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
}> = [
  { value: "HOME", label: "Home", icon: Home },
  { value: "TRIP", label: "Trip", icon: Send },
  { value: "DINING", label: "Dining", icon: Coffee },
  { value: "UTILITIES", label: "Utilities", icon: Zap },
  { value: "OTHER", label: "Other", icon: MoreHorizontal },
];

export interface CreateGroupCategoryPickerProps {
  value: GroupResource["category"];
  onChange: (value: GroupResource["category"]) => void;
  disabled?: boolean;
  idPrefix?: string;
}

export function CreateGroupCategoryPicker({
  value,
  onChange,
  disabled = false,
  idPrefix = "create-group-category",
}: CreateGroupCategoryPickerProps) {
  return (
    <div className="flex flex-col gap-2">
      <span className="text-body-sm font-medium text-on-surface">Category</span>
      <div
        id={`${idPrefix}-radiogroup`}
        role="radiogroup"
        aria-label="Category"
        aria-disabled={disabled || undefined}
        className="flex flex-wrap gap-1.5"
      >
        {CATEGORY_OPTIONS.map((option, index) => {
          const Icon = option.icon;
          const isActive = value === option.value;
          return (
            <Button
              key={option.value}
              id={`${idPrefix}-${option.value.toLowerCase()}`}
              type="button"
              role="radio"
              aria-label={option.label}
              aria-checked={isActive}
              disabled={disabled}
              tabIndex={isActive && !disabled ? 0 : -1}
              variant={isActive ? "primary" : "secondary"}
              size="sm"
              leftIcon={<Icon className="h-3.5 w-3.5" aria-hidden={true} />}
              onClick={() => {
                if (!disabled) onChange(option.value);
              }}
              onKeyDown={(e) => {
                if (disabled) return;
                let nextIndex: number | null = null;
                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  nextIndex = (index + 1) % CATEGORY_OPTIONS.length;
                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  nextIndex =
                    (index - 1 + CATEGORY_OPTIONS.length) %
                    CATEGORY_OPTIONS.length;
                }
                if (nextIndex !== null) {
                  e.preventDefault();
                  onChange(CATEGORY_OPTIONS[nextIndex].value);
                  const radios =
                    e.currentTarget.parentElement?.querySelectorAll<HTMLElement>(
                      '[role="radio"]',
                    );
                  radios?.[nextIndex]?.focus();
                }
              }}
              className={cn(
                "min-h-11 px-2.5 text-xs motion-transition-interactive motion-press-pill sm:min-h-8",
                isActive
                  ? "motion-pill-pop"
                  : "border-outline-variant/60 bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high",
              )}
            >
              {option.label}
            </Button>
          );
        })}
      </div>
    </div>
  );
}
