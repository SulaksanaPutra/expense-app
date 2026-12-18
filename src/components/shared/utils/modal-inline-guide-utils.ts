export const SPOTLIGHT_PADDING = 6;
export const AUTO_OPEN_RETRY_MS = 180;
export const AUTO_OPEN_MAX_ATTEMPTS = 4;

const POPOVER_MAX_WIDTH = 340;
const POPOVER_EST_HEIGHT = 188;
const VIEWPORT_MARGIN = 16;

export function findModalTourTarget(sectionId: string): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const selector = `[data-modal-tour="${sectionId}"]`;
  const openDialogs = document.querySelectorAll<HTMLElement>("dialog[open]");
  for (const dialog of openDialogs) {
    const match = dialog.querySelector<HTMLElement>(selector);
    if (match) return match;
  }
  return document.querySelector<HTMLElement>(selector);
}

export function getVisibleTargetRect(el: HTMLElement | null): DOMRect | null {
  if (!el || typeof window === "undefined") return null;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const style = window.getComputedStyle(el);
  if (style.visibility === "hidden" || style.display === "none") return null;
  return rect;
}

export function computePopoverPosition(
  rect: { top: number; left: number; width: number; height: number },
  vw: number,
  vh: number,
): { top: number; left: number } {
  const cardWidth = Math.min(POPOVER_MAX_WIDTH, vw - VIEWPORT_MARGIN * 2);
  const gap = 12;

  const clampX = (x: number) =>
    Math.max(VIEWPORT_MARGIN, Math.min(x, vw - cardWidth - VIEWPORT_MARGIN));
  const clampY = (y: number) =>
    Math.max(
      VIEWPORT_MARGIN,
      Math.min(y, vh - POPOVER_EST_HEIGHT - VIEWPORT_MARGIN),
    );

  const candidates: Array<{
    fits: boolean;
    pos: { top: number; left: number };
  }> = [
    {
      fits:
        rect.top + rect.height + gap + POPOVER_EST_HEIGHT + VIEWPORT_MARGIN <=
        vh,
      pos: {
        top: rect.top + rect.height + gap,
        left: clampX(rect.left + rect.width / 2 - cardWidth / 2),
      },
    },
    {
      fits: rect.top - gap - POPOVER_EST_HEIGHT - VIEWPORT_MARGIN >= 0,
      pos: {
        top: rect.top - gap - POPOVER_EST_HEIGHT,
        left: clampX(rect.left + rect.width / 2 - cardWidth / 2),
      },
    },
    {
      fits: rect.left + rect.width + gap + cardWidth + VIEWPORT_MARGIN <= vw,
      pos: {
        top: clampY(rect.top + rect.height / 2 - POPOVER_EST_HEIGHT / 2),
        left: rect.left + rect.width + gap,
      },
    },
    {
      fits: rect.left - gap - cardWidth - VIEWPORT_MARGIN >= 0,
      pos: {
        top: clampY(rect.top + rect.height / 2 - POPOVER_EST_HEIGHT / 2),
        left: rect.left - gap - cardWidth,
      },
    },
  ];

  const match = candidates.find((c) => c.fits) ?? candidates[0];
  return {
    top: clampY(match.pos.top),
    left: clampX(match.pos.left),
  };
}
