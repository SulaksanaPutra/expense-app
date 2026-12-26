import type { HelperMutatedEventDetail } from "@/utils/ai-helper-ui-types";

export type { HelperMutatedEventDetail };
export const HELPER_MUTATED_EVENT = "ledgersplit:helper-mutated";
export const HELPER_OPEN_EVENT = "ledgersplit:helper-open";

export function dispatchHelperMutatedEvent(
  detail: HelperMutatedEventDetail,
): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<HelperMutatedEventDetail>(HELPER_MUTATED_EVENT, {
      detail,
    }),
  );
}

export function subscribeHelperMutatedEvent(
  listener: (detail: HelperMutatedEventDetail) => void,
): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleEvent = (event: Event) => {
    const detail = (event as CustomEvent<HelperMutatedEventDetail>).detail;
    if (!detail) return;
    listener(detail);
  };
  window.addEventListener(HELPER_MUTATED_EVENT, handleEvent);
  return () => {
    window.removeEventListener(HELPER_MUTATED_EVENT, handleEvent);
  };
}

export function dispatchHelperOpenEvent(): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(HELPER_OPEN_EVENT));
}

export function subscribeHelperOpenEvent(listener: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  const handleEvent = () => {
    listener();
  };
  window.addEventListener(HELPER_OPEN_EVENT, handleEvent);
  return () => {
    window.removeEventListener(HELPER_OPEN_EVENT, handleEvent);
  };
}
