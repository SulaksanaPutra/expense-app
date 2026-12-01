import type * as React from "react";

export interface FloatingMenuPositionOptions {
  placement?: "bottom" | "top";
  align?: "left" | "right";
  minWidth?: number;
  minSpaceBelow?: number;
  requireTopSpaceForFlip?: boolean;
  zIndex?: number;
  offset?: number;
}

export function computeFloatingMenuPosition(
  triggerEl: HTMLElement | null,
  {
    placement = "bottom",
    align = "left",
    minWidth,
    minSpaceBelow = 260,
    requireTopSpaceForFlip = false,
    zIndex = 60,
    offset = 6,
  }: FloatingMenuPositionOptions = {},
): React.CSSProperties | null {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const viewportHeight = window.innerHeight || 800;
  const viewportWidth = window.innerWidth || 1280;
  const spaceBelow = viewportHeight - rect.bottom;
  const canFlipUpward = requireTopSpaceForFlip
    ? rect.top > minSpaceBelow
    : rect.top > spaceBelow;
  const openUpward =
    placement === "top" || (spaceBelow < minSpaceBelow && canFlipUpward);

  const availableSpace = openUpward
    ? rect.top - offset - 8
    : viewportHeight - rect.bottom - offset - 8;

  const nextStyle: React.CSSProperties = {
    position: "fixed",
    zIndex,
    maxHeight: Math.max(120, Math.min(240, availableSpace)),
  };

  if (openUpward) {
    nextStyle.bottom = Math.max(8, viewportHeight - rect.top + offset);
  } else {
    nextStyle.top = Math.min(viewportHeight - 16, rect.bottom + offset);
  }

  if (minWidth !== undefined) {
    const width = Math.min(
      Math.max(rect.width, minWidth),
      Math.max(120, viewportWidth - 16),
    );
    nextStyle.width = width;
    const idealLeft = align === "right" ? rect.right - width : rect.left;
    nextStyle.left = Math.min(
      Math.max(8, idealLeft),
      Math.max(8, viewportWidth - width - 8),
    );
  } else if (align === "right") {
    const estimatedWidth = Math.max(rect.width, 180);
    const maxRight = Math.max(8, viewportWidth - estimatedWidth - 8);
    nextStyle.right = Math.min(
      Math.max(8, viewportWidth - rect.right),
      maxRight,
    );
  } else {
    const estimatedWidth = Math.max(rect.width, 180);
    nextStyle.left = Math.min(
      Math.max(8, rect.left),
      Math.max(8, viewportWidth - estimatedWidth - 8),
    );
  }

  return nextStyle;
}

export function findFirstEnabledIndex<T extends { disabled?: boolean }>(
  items: readonly T[],
): number {
  return items.findIndex((item) => !item.disabled);
}

export function findLastEnabledIndex<T extends { disabled?: boolean }>(
  items: readonly T[],
): number {
  for (let i = items.length - 1; i >= 0; i -= 1) {
    if (!items[i]?.disabled) return i;
  }
  return -1;
}

export function findNextEnabledIndex<T extends { disabled?: boolean }>(
  items: readonly T[],
  start: number,
  step: 1 | -1,
): number {
  const len = items.length;
  if (len === 0) return -1;
  for (let offset = 1; offset <= len; offset += 1) {
    const idx = (start + step * offset + len) % len;
    if (!items[idx]?.disabled) return idx;
  }
  return -1;
}

export function filterSelectOptions<
  T extends { label: string; description?: string },
>(options: readonly T[], searchQuery: string, isSearchable: boolean): T[] {
  const q = searchQuery.trim().toLowerCase();
  if (!isSearchable || !q) return options as T[];
  return options.filter(
    (opt) =>
      opt.label.toLowerCase().includes(q) ||
      opt.description?.toLowerCase().includes(q),
  );
}
