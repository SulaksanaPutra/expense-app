import type { PAGE_TOURS } from "@/components/shared/utils/tour-steps";

export const SPOTLIGHT_PADDING = 8;
export const TOOLTIP_WIDTH_DESKTOP = 368;
export const TOOLTIP_EST_HEIGHT = 232;
export const VIEWPORT_MARGIN = 16;
export const MOBILE_BOTTOM_NAV_CLEARANCE = 104;
export const AUTO_TRIGGER_DELAY_MS = 350;

export function findVisibleTargetWithRect(
  selector: string | null,
): { el: HTMLElement; rect: DOMRect } | null {
  if (!selector || typeof document === "undefined") return null;
  const nodes = document.querySelectorAll<HTMLElement>(selector);
  for (const el of nodes) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const style = window.getComputedStyle(el);
      if (style.visibility !== "hidden" && style.display !== "none") {
        return { el, rect };
      }
    }
  }
  return null;
}

export function findVisibleTarget(selector: string | null): HTMLElement | null {
  return findVisibleTargetWithRect(selector)?.el ?? null;
}

export function findNextAvailableStepIndex(
  steps: readonly (typeof PAGE_TOURS)[keyof typeof PAGE_TOURS][number][],
  fromIndex: number,
  direction: 1 | -1,
): number | null {
  let idx = fromIndex + direction;
  while (idx >= 0 && idx < steps.length) {
    const step = steps[idx];
    if (step.target === null || findVisibleTarget(step.target) !== null) {
      return idx;
    }
    idx += direction;
  }
  return null;
}

export function measureMobileBottomClearance(vh: number): number {
  if (typeof document === "undefined") return MOBILE_BOTTOM_NAV_CLEARANCE;
  let obstacleTop = vh;
  const nav = document.querySelector<HTMLElement>(
    'nav[aria-label="Mobile primary navigation"]',
  );
  if (nav) {
    const navRect = nav.getBoundingClientRect();
    if (navRect.height > 0 && navRect.top < vh) {
      obstacleTop = Math.min(obstacleTop, navRect.top);
    }
  }
  const fab = document.getElementById("mobile-bottom-nav-add-expense-button");
  if (fab) {
    const fabRect = fab.getBoundingClientRect();
    if (fabRect.height > 0 && fabRect.top < vh) {
      obstacleTop = Math.min(obstacleTop, fabRect.top - 4);
    }
  }
  if (obstacleTop < vh) {
    return Math.max(
      MOBILE_BOTTOM_NAV_CLEARANCE,
      Math.ceil(vh - obstacleTop + VIEWPORT_MARGIN),
    );
  }
  return MOBILE_BOTTOM_NAV_CLEARANCE;
}

export function computeTooltipPosition(
  rect: { top: number; left: number; width: number; height: number },
  preferred: (typeof PAGE_TOURS)[keyof typeof PAGE_TOURS][number]["preferredPlacement"] = "bottom",
  vw: number,
  vh: number,
  cardWidth: number = TOOLTIP_WIDTH_DESKTOP,
  cardHeight: number = TOOLTIP_EST_HEIGHT,
): { top: number; left: number } {
  const gap = 14;
  const effectiveWidth = Math.min(
    cardWidth > 0 ? cardWidth : TOOLTIP_WIDTH_DESKTOP,
    Math.max(0, vw - VIEWPORT_MARGIN * 2),
  );
  const effectiveHeight = Math.min(
    cardHeight > 0 ? cardHeight : TOOLTIP_EST_HEIGHT,
    Math.max(0, vh - VIEWPORT_MARGIN * 2),
  );

  const maxLeft = Math.max(
    VIEWPORT_MARGIN,
    vw - effectiveWidth - VIEWPORT_MARGIN,
  );
  const maxTop = Math.max(
    VIEWPORT_MARGIN,
    vh - effectiveHeight - VIEWPORT_MARGIN,
  );

  const clampX = (x: number) => Math.max(VIEWPORT_MARGIN, Math.min(x, maxLeft));
  const clampY = (y: number) => Math.max(VIEWPORT_MARGIN, Math.min(y, maxTop));

  const candidates: Array<{
    side: "top" | "bottom" | "left" | "right";
    fits: boolean;
    pos: { top: number; left: number };
  }> = [
    {
      side: "bottom",
      fits:
        rect.top + rect.height + gap + effectiveHeight + VIEWPORT_MARGIN <= vh,
      pos: {
        top: rect.top + rect.height + gap,
        left: clampX(rect.left + rect.width / 2 - effectiveWidth / 2),
      },
    },
    {
      side: "top",
      fits: rect.top - gap - effectiveHeight - VIEWPORT_MARGIN >= 0,
      pos: {
        top: rect.top - gap - effectiveHeight,
        left: clampX(rect.left + rect.width / 2 - effectiveWidth / 2),
      },
    },
    {
      side: "right",
      fits:
        rect.left + rect.width + gap + effectiveWidth + VIEWPORT_MARGIN <= vw,
      pos: {
        top: clampY(rect.top + rect.height / 2 - effectiveHeight / 2),
        left: rect.left + rect.width + gap,
      },
    },
    {
      side: "left",
      fits: rect.left - gap - effectiveWidth - VIEWPORT_MARGIN >= 0,
      pos: {
        top: clampY(rect.top + rect.height / 2 - effectiveHeight / 2),
        left: rect.left - gap - effectiveWidth,
      },
    },
  ];

  const ordered = [
    ...candidates.filter((c) => c.side === preferred),
    ...candidates.filter((c) => c.side !== preferred),
  ];

  const match = ordered.find((c) => c.fits) ?? ordered[0];
  return {
    top: clampY(match.pos.top),
    left: clampX(match.pos.left),
  };
}
