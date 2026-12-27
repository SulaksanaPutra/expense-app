"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/utils/cn";

export interface ExpensesCategoryOverflowMenuProps {
  overflowCategoryPills: Array<{
    value: string;
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
    iconColor: string;
  }>;
  selectedCategory: string;
  selectedOverflowCategory: {
    value: string;
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
    iconColor: string;
  } | null;
  onCategoryChange: (cat: string) => void;
}

const MENU_WIDTH_PX = 208;
const VIEWPORT_MARGIN_PX = 12;

export function ExpensesCategoryOverflowMenu({
  overflowCategoryPills,
  selectedCategory,
  selectedOverflowCategory,
  onCategoryChange,
}: ExpensesCategoryOverflowMenuProps) {
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const [coords, setCoords] = React.useState<{ top: number; left: number }>({
    top: 0,
    left: 0,
  });
  const moreMenuRef = React.useRef<HTMLDivElement | null>(null);
  const moreButtonRef = React.useRef<HTMLButtonElement | null>(null);

  const computeCoords = React.useCallback(() => {
    const trigger = moreButtonRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const clampedLeft = Math.max(
      VIEWPORT_MARGIN_PX,
      Math.min(
        rect.left,
        window.innerWidth - MENU_WIDTH_PX - VIEWPORT_MARGIN_PX,
      ),
    );
    setCoords({
      top: Math.round(rect.bottom + 8),
      left: Math.round(clampedLeft),
    });
  }, []);

  const attachMenuRef = React.useCallback(
    (menuEl: HTMLDivElement | null) => {
      if (!menuEl) return;

      computeCoords();

      const checkedItem = menuEl.querySelector<HTMLElement>(
        '[role="menuitemradio"][aria-checked="true"]',
      );
      const firstItem = menuEl.querySelector<HTMLElement>(
        '[role="menuitemradio"]',
      );
      (checkedItem ?? firstItem)?.focus();

      const handlePointerDown = (event: PointerEvent) => {
        const target = event.target as Node | null;
        if (!target) return;
        if (moreMenuRef.current?.contains(target)) return;
        if (menuEl.contains(target)) return;
        setMoreMenuOpen(false);
      };
      const handleKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Escape") {
          event.preventDefault();
          setMoreMenuOpen(false);
          moreButtonRef.current?.focus();
          return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          const items = Array.from(
            menuEl.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
          );
          if (items.length === 0) return;
          event.preventDefault();
          const activeIdx = items.indexOf(
            document.activeElement as HTMLElement,
          );
          const nextIdx =
            event.key === "ArrowDown"
              ? activeIdx === -1
                ? 0
                : (activeIdx + 1) % items.length
              : activeIdx === -1
                ? items.length - 1
                : (activeIdx - 1 + items.length) % items.length;
          items[nextIdx]?.focus();
        }
      };
      const handleReposition = () => {
        computeCoords();
      };
      document.addEventListener("pointerdown", handlePointerDown);
      document.addEventListener("keydown", handleKeyDown);
      window.addEventListener("resize", handleReposition);
      window.addEventListener("scroll", handleReposition, true);
      return () => {
        document.removeEventListener("pointerdown", handlePointerDown);
        document.removeEventListener("keydown", handleKeyDown);
        window.removeEventListener("resize", handleReposition);
        window.removeEventListener("scroll", handleReposition, true);
      };
    },
    [computeCoords],
  );

  if (overflowCategoryPills.length === 0) return null;

  const portalTarget = typeof document !== "undefined" ? document.body : null;
  const menuNode = moreMenuOpen ? (
    <div
      ref={attachMenuRef}
      id="expenses-category-more-menu"
      role="menu"
      aria-label="More categories"
      style={{ top: coords.top, left: coords.left }}
      className="motion-popover-in fixed z-50 w-52 overflow-hidden rounded-card border border-hairline bg-surface-container-lowest p-1.5 shadow-xl"
    >
      {overflowCategoryPills.map((cat) => {
        const Icon = cat.icon;
        const isSelected =
          selectedCategory.toLowerCase() === cat.value.toLowerCase();
        return (
          <button
            key={cat.value}
            id={`expenses-category-filter-${cat.value.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
            type="button"
            role="menuitemradio"
            aria-label={cat.label}
            aria-checked={isSelected}
            onClick={() => {
              onCategoryChange(isSelected ? "all" : cat.value);
              setMoreMenuOpen(false);
            }}
            className={cn(
              "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-xs font-medium motion-transition-interactive focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2 sm:min-h-8 sm:py-1.5",
              isSelected
                ? "bg-primary/10 text-primary hover:bg-primary/15"
                : "text-on-surface hover:bg-surface-pearl",
            )}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon
                className={cn("h-3.5 w-3.5 shrink-0", cat.iconColor)}
                aria-hidden={true}
              />
              <span className="truncate">{cat.label}</span>
            </span>
            {isSelected && (
              <Check
                className="h-3.5 w-3.5 shrink-0 text-primary"
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <div ref={moreMenuRef} className="relative shrink-0">
      <Button
        ref={moreButtonRef}
        id="expenses-category-filter-more"
        type="button"
        size="sm"
        variant={selectedOverflowCategory ? "primary" : "secondary"}
        aria-label={
          selectedOverflowCategory
            ? `${selectedOverflowCategory.label} (+${overflowCategoryPills.length} more categories)`
            : `+${overflowCategoryPills.length} more categories`
        }
        aria-haspopup="menu"
        aria-expanded={moreMenuOpen}
        aria-controls="expenses-category-more-menu"
        onClick={() => {
          if (!moreMenuOpen) {
            computeCoords();
          }
          setMoreMenuOpen((prev) => !prev);
        }}
        className={cn(
          "h-8 gap-1.5 whitespace-nowrap px-3 text-xs motion-transition-interactive motion-press-pill",
          selectedOverflowCategory && "motion-pill-pop",
        )}
      >
        {selectedOverflowCategory ? (
          <>
            <selectedOverflowCategory.icon
              className="h-3.5 w-3.5 shrink-0 text-on-primary"
              aria-hidden={true}
            />
            <span>{selectedOverflowCategory.label}</span>
          </>
        ) : (
          <span>+{overflowCategoryPills.length} more</span>
        )}
        <ChevronDown
          className={cn(
            "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
            moreMenuOpen && "rotate-180",
          )}
          aria-hidden="true"
        />
      </Button>

      {menuNode && portalTarget
        ? createPortal(menuNode, portalTarget)
        : menuNode}
    </div>
  );
}
