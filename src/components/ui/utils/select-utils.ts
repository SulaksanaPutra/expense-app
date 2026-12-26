import type * as React from "react";

export function computeFloatingMenuPosition(
  triggerEl: HTMLElement | null,
  {
    placement = "bottom",
    align = "left",
    minWidth,
    minSpaceBelow = 260,
    maxHeight = 240,
    requireTopSpaceForFlip = false,
    zIndex = 60,
    offset = 6,
  }: {
    placement?: "bottom" | "top";
    align?: "left" | "right";
    minWidth?: number;
    minSpaceBelow?: number;
    maxHeight?: number;
    requireTopSpaceForFlip?: boolean;
    zIndex?: number;
    offset?: number;
  } = {},
): React.CSSProperties | null {
  if (!triggerEl) return null;
  const rect = triggerEl.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;

  const vv = window.visualViewport;
  const viewportHeight = vv?.height ?? window.innerHeight ?? 800;
  const viewportTop = vv?.offsetTop ?? 0;
  const viewportBottom = viewportTop + viewportHeight;
  const viewportWidth = window.innerWidth || 1280;
  const spaceBelow = viewportBottom - rect.bottom;
  const spaceAbove = rect.top - viewportTop;
  const canFlipUpward = requireTopSpaceForFlip
    ? spaceAbove > minSpaceBelow
    : spaceAbove > spaceBelow;
  const openUpward =
    placement === "top" || (spaceBelow < minSpaceBelow && canFlipUpward);

  const availableSpace = openUpward
    ? spaceAbove - offset - 8
    : spaceBelow - offset - 8;

  const nextStyle: React.CSSProperties = {
    position: "fixed",
    zIndex,
    maxHeight: Math.max(72, Math.min(maxHeight, availableSpace)),
  };

  if (openUpward) {
    nextStyle.bottom = Math.max(8, (window.innerHeight || viewportHeight) - rect.top + offset);
  } else {
    nextStyle.top = Math.min(viewportBottom - 16, rect.bottom + offset);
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
