"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";
import { cn } from "@/utils/cn";
import {
  computeFloatingMenuPosition,
  findFirstEnabledIndex,
  findLastEnabledIndex,
  findNextEnabledIndex,
} from "./utils/select-utils";

export interface DropdownItemProps {
  id: string;
  label?: string;
  icon?: React.ReactNode;
  onSelect?: () => void;
  danger?: boolean;
  disabled?: boolean;
  separator?: boolean;
}

export interface DropdownProps {
  id?: string;
  "data-testid"?: string;
  items: DropdownItemProps[];
  trigger?: React.ReactNode;
  triggerAriaLabel?: string;
  variant?: "action-menu" | "button";
  align?: "left" | "right";
  disabled?: boolean;
  className?: string;
}

export function Dropdown({
  id,
  "data-testid": dataTestId,
  items,
  trigger,
  triggerAriaLabel = "Open actions menu",
  variant = "action-menu",
  align = "right",
  disabled = false,
  className,
}: DropdownProps) {
  const [open, setOpen] = React.useState(false);
  const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties | null>(
    null,
  );
  const [portalTarget, setPortalTarget] = React.useState<Element | null>(null);
  const generatedId = React.useId();
  const triggerId = id ?? `${generatedId}-trigger`;
  const menuId = `${generatedId}-menu`;

  const containerRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const computeMenuPosition = React.useCallback(
    () =>
      computeFloatingMenuPosition(triggerRef.current, {
        align,
        minWidth: 180,
        minSpaceBelow: 240,
        maxHeight: 420,
        requireTopSpaceForFlip: true,
        zIndex: 50,
      }),
    [align],
  );

  const openDropdown = React.useCallback(() => {
    const pos = computeMenuPosition();
    setMenuStyle(pos);
    if (pos && typeof document !== "undefined") {
      setPortalTarget(triggerRef.current?.closest("dialog") ?? document.body);
    } else {
      setPortalTarget(null);
    }
    setOpen(true);
  }, [computeMenuPosition]);

  const closeDropdown = React.useCallback(() => {
    setOpen(false);
    setMenuStyle(null);
    setPortalTarget(null);
  }, []);

  const actionableItems = React.useMemo(
    () => items.filter((item) => !item.separator),
    [items],
  );

  const actionIndexMap = React.useMemo(() => {
    const map = new Map<string, number>();
    let cursor = 0;
    for (const item of items) {
      if (!item.separator) {
        map.set(item.id, cursor);
        cursor += 1;
      }
    }
    return map;
  }, [items]);

  const menuRefCallback = React.useCallback(
    (node: HTMLDivElement | null) => {
      menuRef.current = node;
      if (!node) return;

      let rafId: number | null = null;
      const handleReposition = () => {
        if (rafId !== null) return;
        rafId = window.requestAnimationFrame(() => {
          rafId = null;
          setMenuStyle(computeMenuPosition());
        });
      };

      const handleOutside = (e: MouseEvent) => {
        const target = e.target as Node;
        const inContainer = containerRef.current?.contains(target) ?? false;
        const inMenu = node.contains(target);
        if (!inContainer && !inMenu) {
          closeDropdown();
        }
      };

      window.addEventListener("scroll", handleReposition, true);
      window.addEventListener("resize", handleReposition);
      document.addEventListener("mousedown", handleOutside);

      return () => {
        if (rafId !== null) {
          window.cancelAnimationFrame(rafId);
        }
        window.removeEventListener("scroll", handleReposition, true);
        window.removeEventListener("resize", handleReposition);
        document.removeEventListener("mousedown", handleOutside);
        menuRef.current = null;
      };
    },
    [computeMenuPosition, closeDropdown],
  );

  const focusItem = (idx: number) => {
    itemRefs.current[idx]?.focus();
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (disabled) return;
    if (e.key === "Escape" && open) {
      e.preventDefault();
      closeDropdown();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openDropdown();
      queueMicrotask(() => {
        const first = findFirstEnabledIndex(actionableItems);
        if (first >= 0) focusItem(first);
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openDropdown();
      queueMicrotask(() => {
        const last = findLastEnabledIndex(actionableItems);
        if (last >= 0) focusItem(last);
      });
    }
  };

  const handleMenuKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    actionIndex: number,
  ) => {
    if (e.key === "Escape") {
      e.preventDefault();
      closeDropdown();
      triggerRef.current?.focus();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const next = findNextEnabledIndex(actionableItems, actionIndex, 1);
      if (next >= 0) focusItem(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = findNextEnabledIndex(actionableItems, actionIndex, -1);
      if (prev >= 0) focusItem(prev);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = findFirstEnabledIndex(actionableItems);
      if (first >= 0) focusItem(first);
    } else if (e.key === "End") {
      e.preventDefault();
      const last = findLastEnabledIndex(actionableItems);
      if (last >= 0) focusItem(last);
    } else if (e.key === "Tab") {
      closeDropdown();
    }
  };

  const menuNode = open ? (
    <div
      ref={menuRefCallback}
      id={menuId}
      role="menu"
      aria-labelledby={triggerId}
      style={menuStyle ?? undefined}
      className={cn(
        "motion-popover-in z-40 min-w-45 overflow-y-auto rounded-panel border border-hairline bg-canvas p-1.5 shadow-lg",
        !menuStyle && "absolute top-full mt-1.5",
        !menuStyle && (align === "right" ? "right-0" : "left-0"),
      )}
    >
      {items.map((item) => {
        if (item.separator) {
          return (
            <hr key={item.id} role="separator" className="my-1 border-t border-divider-soft" />
          );
        }

        const currentIdx = actionIndexMap.get(item.id) ?? 0;

        return (
          <button
            key={item.id}
            id={`${menuId}-item-${item.id}`}
            ref={(el) => {
              itemRefs.current[currentIdx] = el;
            }}
            type="button"
            role="menuitem"
            aria-label={item.label ?? item.id}
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              item.onSelect?.();
              closeDropdown();
              triggerRef.current?.focus();
            }}
            onKeyDown={(e) => handleMenuKeyDown(e, currentIdx)}
            className={cn(
              "flex min-h-11 sm:min-h-8 w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-body-sm font-medium transition-colors",
              "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:-outline-offset-2",
              item.danger
                ? "text-error hover:bg-error-container/40 focus:bg-error-container/40"
                : "text-on-surface hover:bg-surface-container-low focus:bg-surface-container-low",
              item.disabled
                ? "opacity-45 cursor-not-allowed"
                : "cursor-pointer",
            )}
          >
            {item.icon && (
              <span
                className="inline-flex shrink-0 items-center"
                aria-hidden="true"
              >
                {item.icon}
              </span>
            )}
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <div ref={containerRef} className={cn("relative inline-block", className)}>
      <button
        ref={triggerRef}
        id={triggerId}
        data-testid={dataTestId}
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={triggerAriaLabel}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeDropdown();
          } else {
            openDropdown();
          }
        }}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          "inline-flex items-center justify-center transition-colors",
          "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
          variant === "action-menu" && !trigger
            ? "h-11 w-11 sm:h-8 sm:w-8 rounded-full text-outline hover:bg-surface-container-low hover:text-on-surface"
            : "h-10 rounded-pill border border-hairline bg-canvas px-4 text-sm font-medium text-on-surface hover:bg-surface-pearl",
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
        )}
      >
        {trigger ?? <MoreVertical className="h-4 w-4" aria-hidden="true" />}
      </button>

      {portalTarget && menuNode
        ? createPortal(menuNode, portalTarget)
        : menuNode}
    </div>
  );
}
