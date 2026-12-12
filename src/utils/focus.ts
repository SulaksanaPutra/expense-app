export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const selector = [
    "a[href]",
    "button:not([disabled])",
    "input:not([disabled])",
    "select:not([disabled])",
    "textarea:not([disabled])",
    '[tabindex]:not([tabindex="-1"])',
  ].join(",");

  return Array.from(container.querySelectorAll<HTMLElement>(selector)).filter(
    (el) => {
      if (
        el.hasAttribute("hidden") ||
        el.closest("[hidden]") !== null ||
        el.getAttribute("aria-hidden") === "true" ||
        el.closest('[aria-hidden="true"]') !== null
      ) {
        return false;
      }
      if (
        typeof window !== "undefined" &&
        typeof window.getComputedStyle === "function"
      ) {
        let current: HTMLElement | null = el;
        while (current && current !== container) {
          const style = window.getComputedStyle(current);
          if (style.display === "none" || style.visibility === "hidden") {
            return false;
          }
          current = current.parentElement;
        }
      }
      return true;
    },
  );
}
