"use client";

import * as React from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

export interface FilterPopoverProps {
  id: string;
  testId?: string;
  label?: string;
  activeCount?: number;
  disabled?: boolean;
  align?: "left" | "right";
  className?: string;
  panelClassName?: string;
  children: React.ReactNode;
}

export function FilterPopover({
  id,
  testId,
  label = "Filters",
  activeCount = 0,
  disabled = false,
  align = "right",
  className,
  panelClassName,
  children,
}: FilterPopoverProps) {
  const [open, setOpen] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const panelId = `${id}-panel`;

  const attachPanelRef = React.useCallback((panelEl: HTMLDivElement | null) => {
    if (!panelEl) return;

    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (containerRef.current?.contains(target)) return;
      if (target.closest('[role="listbox"], [role="menu"]')) return;
      setOpen(false);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const hasActive = activeCount > 0;

  return (
    <div ref={containerRef} className={cn("relative shrink-0", className)}>
      <Button
        ref={triggerRef}
        id={id}
        data-testid={testId ?? id}
        type="button"
        size="sm"
        variant={hasActive ? "primary" : "secondary"}
        disabled={disabled}
        aria-label={hasActive ? `${label} (${activeCount} active)` : label}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          "h-8 gap-1.5 whitespace-nowrap px-3 text-xs motion-transition-interactive motion-press-pill",
          hasActive && "motion-pill-pop",
        )}
      >
        <SlidersHorizontal
          className={cn(
            "h-3.5 w-3.5 shrink-0",
            hasActive ? "text-on-primary" : "text-outline",
          )}
          aria-hidden="true"
        />
        <span>{hasActive ? `${label} (${activeCount})` : label}</span>
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </Button>

      {open && (
        <div
          ref={attachPanelRef}
          id={panelId}
          data-testid={panelId}
          role="dialog"
          aria-label={label}
          className={cn(
            "motion-popover-in absolute top-full z-30 mt-2 w-72 rounded-card border border-hairline bg-surface-container-lowest p-3 shadow-xl",
            align === "right" ? "right-0" : "left-0",
            panelClassName,
          )}
        >
          <div className="flex flex-col gap-2.5">{children}</div>
        </div>
      )}
    </div>
  );
}
