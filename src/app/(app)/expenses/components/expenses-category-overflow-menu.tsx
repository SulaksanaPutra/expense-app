"use client";

import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { cn } from "@/utils/cn";

export interface ExpensesCategoryOverflowMenuProps {
  overflowCategoryPills: Array<{
    value: string;
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
    iconColor: string;
  }>;
  selectedCategory: string;
  selectedOverflowCategory: ({
    value: string;
    label: string;
    icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
    iconColor: string;
  }) | null;
  onCategoryChange: (cat: string) => void;
}

export function ExpensesCategoryOverflowMenu({
  overflowCategoryPills,
  selectedCategory,
  selectedOverflowCategory,
  onCategoryChange,
}: ExpensesCategoryOverflowMenuProps) {
  const [moreMenuOpen, setMoreMenuOpen] = React.useState(false);
  const moreMenuRef = React.useRef<HTMLDivElement | null>(null);
  const moreButtonRef = React.useRef<HTMLButtonElement | null>(null);

  React.useEffect(() => {
    if (!moreMenuOpen) return;

    const menuEl =
      moreMenuRef.current?.querySelector<HTMLElement>('[role="menu"]');
    if (menuEl) {
      const checkedItem = menuEl.querySelector<HTMLElement>(
        '[role="menuitemradio"][aria-checked="true"]',
      );
      const firstItem = menuEl.querySelector<HTMLElement>(
        '[role="menuitemradio"]',
      );
      (checkedItem ?? firstItem)?.focus();
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (
        moreMenuRef.current &&
        !moreMenuRef.current.contains(event.target as Node)
      ) {
        setMoreMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setMoreMenuOpen(false);
        moreButtonRef.current?.focus();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        const menu =
          moreMenuRef.current?.querySelector<HTMLElement>('[role="menu"]');
        if (!menu) return;
        const items = Array.from(
          menu.querySelectorAll<HTMLElement>('[role="menuitemradio"]'),
        );
        if (items.length === 0) return;
        event.preventDefault();
        const activeIdx = items.indexOf(document.activeElement as HTMLElement);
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
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [moreMenuOpen]);

  if (overflowCategoryPills.length === 0) return null;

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
        onClick={() => setMoreMenuOpen((prev) => !prev)}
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

      {moreMenuOpen && (
        <div
          id="expenses-category-more-menu"
          role="menu"
          aria-label="More categories"
          className="motion-popover-in absolute left-0 top-full z-30 mt-2 w-52 overflow-hidden rounded-card border border-hairline bg-surface-container-lowest p-1.5 shadow-xl"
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
                  "flex w-full cursor-pointer items-center justify-between gap-2 rounded-sm px-2.5 py-2 text-left text-xs font-medium motion-transition-interactive focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:outline-offset-2",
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
      )}
    </div>
  );
}
