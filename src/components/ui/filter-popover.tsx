"use client";

import * as React from "react";
import { createPortal } from "react-dom";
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

const POPOVER_WIDTH_PX = 288;
const VIEWPORT_MARGIN_PX = 12;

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
  const [portalTarget, setPortalTarget] = React.useState<HTMLElement | null>(
    null,
  );
  const [coords, setCoords] = React.useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const panelRef = React.useRef<HTMLDivElement | null>(null);
  const panelId = `${id}-panel`;

  const computeCoords = React.useCallback(() => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const width = panelRef.current?.offsetWidth || POPOVER_WIDTH_PX;
    const rawLeft = align === "right" ? rect.right - width : rect.left;
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(rawLeft, window.innerWidth - width - VIEWPORT_MARGIN_PX),
    );
    setCoords({
      top: Math.round(rect.bottom + 8),
      left: Math.round(clampedLeft),
    });
  }, [align]);

  const attachPanelRef = React.useCallback(
    (panelEl: HTMLDivElement | null) => {
      panelRef.current = panelEl;
      if (!panelEl) return;

      computeCoords();

      const handlePointerDown = (event: MouseEvent) => {
        const target = event.target as HTMLElement | null;
        if (!target) return;
        if (containerRef.current?.contains(target)) return;
        if (panelEl.contains(target)) return;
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

      const handleReposition = () => {
        computeCoords();
      };

      document.addEventListener("mousedown", handlePointerDown);
      document.addEventListener("keydown", handleKeyDown);
      window.addEventListener("resize", handleReposition);
      window.addEventListener("scroll", handleReposition, true);
      return () => {
        document.removeEventListener("mousedown", handlePointerDown);
        document.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("resize", handleReposition);
        window.removeEventListener("scroll", handleReposition, true);
      };
    },
    [computeCoords],
  );

  const hasActive = activeCount > 0;

  const panelNode = open ? (
    <div
      ref={attachPanelRef}
      id={panelId}
      data-testid={panelId}
      role="dialog"
      aria-label={label}
      style={{ top: coords.top, left: coords.left }}
      className={cn(
        "motion-popover-in fixed z-50 w-72 rounded-card border border-hairline bg-surface-container-lowest p-3 shadow-xl",
        panelClassName,
      )}
    >
      <div className="flex flex-col gap-2.5">{children}</div>
    </div>
  ) : null;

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
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (!open) {
            setPortalTarget(
              triggerRef.current?.closest("dialog") ??
                (typeof document !== "undefined" ? document.body : null),
            );
            computeCoords();
          }
          setOpen((prev) => !prev);
        }}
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

      {panelNode && portalTarget
        ? createPortal(panelNode, portalTarget)
        : panelNode}
    </div>
  );
}
