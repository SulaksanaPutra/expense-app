"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, MoreVertical, Search } from "lucide-react";
import { cn } from "@/lib/cn";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
  icon?: React.ReactNode;
}

export type SelectVariant = "default" | "pill-select" | "searchable-select";

export interface SelectProps {
  options: SelectOption[];
  value?: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: string;
  error?: string;
  variant?: SelectVariant;
  menuPlacement?: "bottom" | "top";
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  id?: string;
  selectedLabel?: React.ReactNode;
  className?: string;
  containerClassName?: string;
  "aria-label"?: string;
  "data-testid"?: string;
}

export function Select({
  options,
  value,
  onChange,
  placeholder = "Select an option",
  label,
  error,
  variant = "default",
  menuPlacement = "bottom",
  searchable,
  searchPlaceholder = "Search options...",
  disabled = false,
  id,
  selectedLabel,
  className,
  containerClassName,
  "aria-label": ariaLabel,
  "data-testid": dataTestId,
}: SelectProps) {
  const [open, setOpen] = React.useState(false);
  const [menuStyle, setMenuStyle] = React.useState<React.CSSProperties | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = React.useState("");
  const [activeIndex, setActiveIndex] = React.useState<number>(-1);
  const [shaking, setShaking] = React.useState(false);
  const prevErrorRef = React.useRef<string | undefined>(error);

  React.useEffect(() => {
    const hadError = Boolean(prevErrorRef.current);
    const hasError = Boolean(error);
    prevErrorRef.current = error;
    if (!hadError && hasError) {
      setShaking(true);
    } else if (!hasError) {
      setShaking(false);
    }
  }, [error]);

  const generatedId = React.useId();
  const selectId = id ?? generatedId;
  const labelId = `${selectId}-label`;
  const listboxId = `${selectId}-listbox`;
  const errorId = `${selectId}-error`;

  const containerRef = React.useRef<HTMLDivElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const searchInputRef = React.useRef<HTMLInputElement>(null);
  const [portalTarget, setPortalTarget] = React.useState<Element | null>(null);

  const isSearchable = searchable ?? variant === "searchable-select";
  const selectedOption = options.find((o) => o.value === value);

  const filteredOptions = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!isSearchable || !q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        opt.description?.toLowerCase().includes(q),
    );
  }, [isSearchable, options, searchQuery]);

  const computeMenuPosition = React.useCallback((): React.CSSProperties | null => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return null;
    const rect = triggerEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return null;

    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1280;
    const spaceBelow = viewportHeight - rect.bottom;
    const openUpward =
      menuPlacement === "top" || (spaceBelow < 260 && rect.top > spaceBelow);

    const width = Math.max(rect.width, 200);
    const left = Math.min(Math.max(8, rect.left), Math.max(8, viewportWidth - width - 8));

    const nextStyle: React.CSSProperties = {
      position: "fixed",
      zIndex: 60,
      left,
      width,
    };
    if (openUpward) {
      nextStyle.bottom = Math.max(8, viewportHeight - rect.top + 6);
    } else {
      nextStyle.top = Math.min(viewportHeight - 16, rect.bottom + 6);
    }
    return nextStyle;
  }, [menuPlacement]);

  const openMenu = React.useCallback(() => {
    const selectedIdx = options.findIndex(
      (opt) => opt.value === value && !opt.disabled,
    );
    const firstEnabled = options.findIndex((opt) => !opt.disabled);
    setActiveIndex(selectedIdx >= 0 ? selectedIdx : firstEnabled);
    const pos = computeMenuPosition();
    setMenuStyle(pos);
    if (pos && typeof document !== "undefined") {
      setPortalTarget(triggerRef.current?.closest("dialog") ?? document.body);
    } else {
      setPortalTarget(null);
    }
    setOpen(true);
  }, [computeMenuPosition, options, value]);

  React.useEffect(() => {
    if (open && isSearchable) {
      searchInputRef.current?.focus();
    }
  }, [open, isSearchable]);

  React.useEffect(() => {
    if (!open) return;

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      const inContainer = containerRef.current?.contains(target) ?? false;
      const inMenu = menuRef.current?.contains(target) ?? false;
      if (!inContainer && !inMenu) {
        setOpen(false);
        setMenuStyle(null);
        setPortalTarget(null);
        setSearchQuery("");
      }
    };

    const handleReposition = () => {
      setMenuStyle(computeMenuPosition());
    };

    document.addEventListener("mousedown", handleOutsideClick);
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [computeMenuPosition, open]);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    setMenuStyle(null);
    setPortalTarget(null);
    setSearchQuery("");
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const commitOption = (option: SelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    closeMenu(true);
  };

  const clampedActiveIndex =
    filteredOptions.length === 0
      ? -1
      : activeIndex >= 0 && activeIndex < filteredOptions.length
        ? activeIndex
        : filteredOptions.findIndex((o) => !o.disabled);

  const moveActiveIndex = (step: 1 | -1) => {
    if (filteredOptions.length === 0) return;
    const len = filteredOptions.length;
    const start =
      clampedActiveIndex < 0 ? (step === 1 ? -1 : 0) : clampedActiveIndex;
    for (let offset = 1; offset <= len; offset += 1) {
      const idx = (start + step * offset + len) % len;
      if (!filteredOptions[idx]?.disabled) {
        setActiveIndex(idx);
        return;
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!open) {
      if (
        e.key === "ArrowDown" ||
        e.key === "ArrowUp" ||
        e.key === "Enter" ||
        e.key === " "
      ) {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    if (e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveActiveIndex(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveActiveIndex(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = filteredOptions.findIndex((o) => !o.disabled);
      if (first >= 0) setActiveIndex(first);
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = filteredOptions.length - 1; i >= 0; i -= 1) {
        if (!filteredOptions[i]?.disabled) {
          setActiveIndex(i);
          break;
        }
      }
    } else if (e.key === "Enter" || (e.key === " " && !isSearchable)) {
      e.preventDefault();
      const activeOpt = filteredOptions[clampedActiveIndex];
      if (activeOpt && !activeOpt.disabled) {
        commitOption(activeOpt);
      }
    } else if (e.key === "Tab") {
      closeMenu(false);
    }
  };

  const activeOptionId =
    open && clampedActiveIndex >= 0 && filteredOptions[clampedActiveIndex]
      ? `${selectId}-opt-${filteredOptions[clampedActiveIndex].value}`
      : undefined;

  const menuNode = open ? (
    <div
              ref={menuRef}
              onKeyDown={handleKeyDown}
              style={menuStyle ?? undefined}
              className={cn(
                "z-50 min-w-50 overflow-hidden rounded-panel border border-hairline bg-canvas p-1.5 shadow-lg",
                !menuStyle && "absolute left-0 w-full",
                !menuStyle &&
                  (menuPlacement === "top" ? "bottom-full mb-1.5" : "top-full mt-1.5"),
              )}
            >
          {isSearchable && (
            <div className="mb-1.5 flex items-center gap-2 rounded-pill border border-hairline bg-surface-container-low px-3 py-1.5">
              <Search className="h-3.5 w-3.5 shrink-0 text-outline" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                className="w-full min-w-0 bg-transparent text-body-sm text-on-surface placeholder:text-outline focus:outline-none"
              />
            </div>
          )}
          <ul
            id={listboxId}
            role="listbox"
            aria-labelledby={label ? labelId : undefined}
            aria-label={!label ? ariaLabel ?? placeholder : undefined}
            aria-activedescendant={activeOptionId}
            className="max-h-60 overflow-y-auto"
          >
            {filteredOptions.length === 0 ? (
              <li className="px-3 py-2 text-body-sm text-outline">
                No matching options
              </li>
            ) : (
              filteredOptions.map((option, idx) => {
                const isSelected = option.value === value;
                const isActive = idx === clampedActiveIndex;
                const optId = `${selectId}-opt-${option.value}`;

                return (
                  <li
                    key={option.value}
                    id={optId}
                    role="option"
                    aria-selected={isSelected}
                    aria-disabled={option.disabled || undefined}
                    onMouseEnter={() => {
                      if (!option.disabled) setActiveIndex(idx);
                    }}
                    onClick={() => commitOption(option)}
                    className={cn(
                      "flex items-center justify-between gap-2 rounded-sm px-3 py-2 text-body-sm transition-colors",
                      option.disabled
                        ? "opacity-45 cursor-not-allowed"
                        : "cursor-pointer",
                      isActive && !option.disabled && "bg-surface-container-low",
                      isSelected && "font-semibold text-primary",
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {option.icon && (
                        <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                          {option.icon}
                        </span>
                      )}
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{option.label}</span>
                        {option.description && (
                          <span className="truncate text-label-sm font-normal text-outline">
                            {option.description}
                          </span>
                        )}
                      </span>
                    </span>
                    {isSelected && (
                      <Check className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    )}
                  </li>
                );
              })
            )}
          </ul>
            </div>
  ) : null;

  return (
    <div
      ref={containerRef}
      onKeyDown={handleKeyDown}
      className={cn("relative flex flex-col gap-1.5", containerClassName)}
    >
      {label && (
        <label
          id={labelId}
          htmlFor={selectId}
          className="text-xs font-semibold tracking-wide text-on-surface-variant"
        >
          {label}
        </label>
      )}
      <button
        ref={triggerRef}
        id={selectId}
        data-testid={dataTestId}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-labelledby={label ? `${labelId} ${selectId}` : undefined}
        aria-label={!label ? ariaLabel ?? placeholder : undefined}
        aria-describedby={error ? errorId : undefined}
        onClick={() => {
          if (disabled) return;
          if (open) {
            closeMenu(false);
          } else {
            openMenu();
          }
        }}
        onAnimationEnd={() => setShaking(false)}
        className={cn(
          "inline-flex items-center justify-between gap-2 border bg-canvas text-left text-sm text-on-surface motion-transition-field",
          "field-focus-visible-ring focus-visible:outline-none",
          variant === "pill-select"
            ? "h-10 rounded-pill px-4"
            : "h-11 rounded-pill px-4",
          error ? "border-danger" : "border-hairline hover:bg-surface-pearl",
          disabled ? "bg-surface-container-low opacity-60 cursor-not-allowed" : "cursor-pointer",
          shaking && "motion-input-shake",
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {selectedOption?.icon && (
            <span className="inline-flex shrink-0 items-center" aria-hidden="true">
              {selectedOption.icon}
            </span>
          )}
          <span
            className={cn(
              "truncate",
              !selectedOption && "text-outline",
            )}
          >
            {selectedLabel ?? (selectedOption ? selectedOption.label : placeholder)}
          </span>
        </span>
        <ChevronDown
          className={cn(
            "h-4 w-4 shrink-0 text-outline motion-chevron-spring",
            open && "rotate-180",
          )}
          aria-hidden="true"
        />
      </button>

      {portalTarget && menuNode ? createPortal(menuNode, portalTarget) : menuNode}

      {error && (
        <p id={errorId} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
    </div>
  );
}

export interface DropdownItem {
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
  items: DropdownItem[];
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
  const generatedId = React.useId();
  const triggerId = id ?? `${generatedId}-trigger`;
  const menuId = `${generatedId}-menu`;

  const containerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const itemRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const computeMenuPosition = React.useCallback((): React.CSSProperties | null => {
    const triggerEl = triggerRef.current;
    if (!triggerEl) return null;
    const rect = triggerEl.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      return null;
    }
    const viewportHeight = window.innerHeight || 800;
    const viewportWidth = window.innerWidth || 1280;
    const spaceBelow = viewportHeight - rect.bottom;
    const openUpward = spaceBelow < 210 && rect.top > 210;

    const nextStyle: React.CSSProperties = {
      position: "fixed",
      zIndex: 50,
    };
    if (openUpward) {
      nextStyle.bottom = Math.max(8, viewportHeight - rect.top + 6);
    } else {
      nextStyle.top = Math.min(viewportHeight - 16, rect.bottom + 6);
    }
    if (align === "right") {
      nextStyle.right = Math.max(8, viewportWidth - rect.right);
    } else {
      nextStyle.left = Math.max(8, rect.left);
    }
    return nextStyle;
  }, [align]);

  const openDropdown = React.useCallback(() => {
    setMenuStyle(computeMenuPosition());
    setOpen(true);
  }, [computeMenuPosition]);

  const closeDropdown = React.useCallback(() => {
    setOpen(false);
    setMenuStyle(null);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const handleReposition = () => {
      setMenuStyle(computeMenuPosition());
    };
    window.addEventListener("scroll", handleReposition, true);
    window.addEventListener("resize", handleReposition);
    return () => {
      window.removeEventListener("scroll", handleReposition, true);
      window.removeEventListener("resize", handleReposition);
    };
  }, [open, computeMenuPosition]);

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

  React.useEffect(() => {
    if (!open) return;

    const handleOutside = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        closeDropdown();
      }
    };

    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open, closeDropdown]);

  const focusItem = (idx: number) => {
    itemRefs.current[idx]?.focus();
  };

  const findEnabledIndex = (start: number, step: 1 | -1): number => {
    const len = actionableItems.length;
    for (let offset = 1; offset <= len; offset += 1) {
      const idx = (start + step * offset + len) % len;
      if (!actionableItems[idx]?.disabled) return idx;
    }
    return -1;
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
        const first = actionableItems.findIndex((i) => !i.disabled);
        if (first >= 0) focusItem(first);
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      openDropdown();
      queueMicrotask(() => {
        for (let i = actionableItems.length - 1; i >= 0; i -= 1) {
          if (!actionableItems[i]?.disabled) {
            focusItem(i);
            break;
          }
        }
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
      const next = findEnabledIndex(actionIndex, 1);
      if (next >= 0) focusItem(next);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      const prev = findEnabledIndex(actionIndex, -1);
      if (prev >= 0) focusItem(prev);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = actionableItems.findIndex((i) => !i.disabled);
      if (first >= 0) focusItem(first);
    } else if (e.key === "End") {
      e.preventDefault();
      for (let i = actionableItems.length - 1; i >= 0; i -= 1) {
        if (!actionableItems[i]?.disabled) {
          focusItem(i);
          break;
        }
      }
    } else if (e.key === "Tab") {
      closeDropdown();
    }
  };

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
            ? "h-8 w-8 rounded-full text-outline hover:bg-surface-container-low hover:text-on-surface"
            : "h-10 rounded-pill border border-hairline bg-canvas px-4 text-sm font-medium text-on-surface hover:bg-surface-pearl",
          disabled ? "opacity-50 cursor-not-allowed" : "cursor-pointer",
        )}
      >
        {trigger ?? <MoreVertical className="h-4 w-4" aria-hidden="true" />}
      </button>

      {open && (
        <div
          id={menuId}
          role="menu"
          aria-labelledby={triggerId}
          style={menuStyle ?? undefined}
          className={cn(
            "z-40 min-w-45 rounded-panel border border-hairline bg-canvas p-1.5 shadow-lg",
            !menuStyle && "absolute top-full mt-1.5",
            !menuStyle && (align === "right" ? "right-0" : "left-0"),
          )}
        >
          {items.map((item) => {
            if (item.separator) {
              return (
                <hr
                  key={item.id}
                  className="my-1 border-t border-divider-soft"
                />
              );
            }

            const currentIdx = actionIndexMap.get(item.id) ?? 0;

            return (
              <button
                key={item.id}
                ref={(el) => {
                  itemRefs.current[currentIdx] = el;
                }}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  if (item.disabled) return;
                  item.onSelect?.();
                  closeDropdown();
                  triggerRef.current?.focus();
                }}
                onKeyDown={(e) => handleMenuKeyDown(e, currentIdx)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-sm px-3 py-2 text-left text-body-sm font-medium transition-colors",
                  "focus-visible:outline-2 focus-visible:outline-primary-focus focus-visible:-outline-offset-2",
                  item.danger
                    ? "text-danger hover:bg-red-50 focus:bg-red-50"
                    : "text-on-surface hover:bg-surface-container-low focus:bg-surface-container-low",
                  item.disabled
                    ? "opacity-45 cursor-not-allowed"
                    : "cursor-pointer",
                )}
              >
                {item.icon && (
                  <span className="inline-flex shrink-0 items-center" aria-hidden="true">
                    {item.icon}
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
