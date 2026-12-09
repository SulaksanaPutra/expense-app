"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  PAGE_TOURS,
  getRouteTourScope,
  type PageTourScope,
  type TourScope,
} from "./tour-steps";

export interface OnboardingContextValue {
  isTourOpen: boolean;
  activeScope: PageTourScope | null;
  activeStepIndex: number;
  startTour: (scope?: PageTourScope) => void;
  closeTour: (markSeen?: boolean) => void;
  nextStep: () => void;
  prevStep: () => void;
  goToStep: (idx: number) => void;
  hasSeenScope: (scope: TourScope) => boolean;
  markScopeSeen: (scope: TourScope) => void;
  resetScope: (scope: TourScope) => void;
  hydrated: boolean;
}

export interface OnboardingProviderProps {
  userId?: string | null;
  children: React.ReactNode;
}

type SeenScopesMap = Partial<Record<TourScope, true>>;

interface PersistedOnboardingState {
  seenScopes: SeenScopesMap;
}

const STORAGE_KEY_PREFIX = "ledgersplit:onboarding:v2:";
const ONBOARDING_STORAGE_EVENT = "ledgersplit:onboarding-change";

export function getOnboardingStorageKey(userId?: string | null): string {
  const normalized = userId && userId.trim().length > 0 ? userId.trim() : "guest";
  return `${STORAGE_KEY_PREFIX}${normalized}`;
}

const DEFAULT_CONTEXT_VALUE: OnboardingContextValue = {
  isTourOpen: false,
  activeScope: null,
  activeStepIndex: 0,
  startTour: () => {},
  closeTour: () => {},
  nextStep: () => {},
  prevStep: () => {},
  goToStep: () => {},
  hasSeenScope: () => false,
  markScopeSeen: () => {},
  resetScope: () => {},
  hydrated: false,
};

const OnboardingContext = React.createContext<OnboardingContextValue>(DEFAULT_CONTEXT_VALUE);

function subscribeNoop(): () => void {
  return () => {};
}

function parsePersistedSeenScopes(raw: string | null): SeenScopesMap {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as Partial<PersistedOnboardingState>;
    const seenScopes: SeenScopesMap = {};
    if (parsed.seenScopes && typeof parsed.seenScopes === "object") {
      for (const [key, val] of Object.entries(parsed.seenScopes)) {
        if (val === true) {
          seenScopes[key as TourScope] = true;
        }
      }
    }
    return seenScopes;
  } catch {
    return {};
  }
}

function writePersistedState(storageKey: string, state: PersistedOnboardingState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch (err) {
    console.warn("Onboarding storage error:", err);
  }
}

export function OnboardingProvider({ userId, children }: OnboardingProviderProps) {
  const pathname = usePathname();
  const storageKey = React.useMemo(() => getOnboardingStorageKey(userId), [userId]);

  const [isTourOpen, setIsTourOpen] = React.useState(false);
  const [activeScope, setActiveScope] = React.useState<PageTourScope | null>(null);
  const [activeStepIndex, setActiveStepIndex] = React.useState(0);
  const [inMemorySeenByKey, setInMemorySeenByKey] = React.useState<Record<string, SeenScopesMap>>({});

  const hydrated = React.useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  const subscribeOnboardingStorage = React.useCallback(
    (callback: () => void) => {
      if (typeof window === "undefined") {
        return () => {};
      }
      const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === storageKey) {
          callback();
        }
      };
      window.addEventListener("storage", onStorage);
      window.addEventListener(ONBOARDING_STORAGE_EVENT, callback);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(ONBOARDING_STORAGE_EVENT, callback);
      };
    },
    [storageKey],
  );

  const getOnboardingSnapshot = React.useCallback(() => {
    if (typeof window === "undefined") return null;
    try {
      return window.localStorage.getItem(storageKey);
    } catch (err) {
      console.warn("Onboarding storage error:", err);
      return null;
    }
  }, [storageKey]);

  const rawPersisted = React.useSyncExternalStore(
    subscribeOnboardingStorage,
    getOnboardingSnapshot,
    () => null,
  );

  const seenScopes = React.useMemo<SeenScopesMap>(
    () => ({
      ...parsePersistedSeenScopes(rawPersisted),
      ...(inMemorySeenByKey[storageKey] ?? {}),
    }),
    [rawPersisted, inMemorySeenByKey, storageKey],
  );

  const markScopeSeen = React.useCallback(
    (scope: TourScope) => {
      setInMemorySeenByKey((prev) => {
        const currentForKey = prev[storageKey];
        if (currentForKey?.[scope]) return prev;
        return {
          ...prev,
          [storageKey]: { ...currentForKey, [scope]: true },
        };
      });
      const current = parsePersistedSeenScopes(getOnboardingSnapshot());
      if (current[scope]) return;
      const next: SeenScopesMap = { ...current, [scope]: true };
      writePersistedState(storageKey, { seenScopes: next });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(ONBOARDING_STORAGE_EVENT));
      }
    },
    [getOnboardingSnapshot, storageKey],
  );

  const resetScope = React.useCallback(
    (scope: TourScope) => {
      setInMemorySeenByKey((prev) => {
        const currentForKey = prev[storageKey];
        if (!currentForKey?.[scope]) return prev;
        const nextForKey: SeenScopesMap = { ...currentForKey };
        delete nextForKey[scope];
        return { ...prev, [storageKey]: nextForKey };
      });
      const current = parsePersistedSeenScopes(getOnboardingSnapshot());
      if (!current[scope]) return;
      const next: SeenScopesMap = { ...current };
      delete next[scope];
      writePersistedState(storageKey, { seenScopes: next });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(ONBOARDING_STORAGE_EVENT));
      }
    },
    [getOnboardingSnapshot, storageKey],
  );

  const hasSeenScope = React.useCallback(
    (scope: TourScope) => Boolean(seenScopes[scope]),
    [seenScopes]
  );

  const startTour = React.useCallback(
    (scope?: PageTourScope) => {
      const resolvedScope =
        scope ?? getRouteTourScope(pathname ?? "") ?? "dashboard";
      setActiveScope(resolvedScope);
      setActiveStepIndex(0);
      setIsTourOpen(true);
    },
    [pathname]
  );

  const closeTour = React.useCallback(
    (markSeen = false) => {
      setIsTourOpen(false);
      if (markSeen && activeScope) {
        markScopeSeen(activeScope);
      }
    },
    [activeScope, markScopeSeen]
  );

  const maxStepIndex = activeScope ? PAGE_TOURS[activeScope].length - 1 : 0;

  const nextStep = React.useCallback(() => {
    setActiveStepIndex((prev) => Math.min(prev + 1, maxStepIndex));
  }, [maxStepIndex]);

  const prevStep = React.useCallback(() => {
    setActiveStepIndex((prev) => Math.max(prev - 1, 0));
  }, []);

  const goToStep = React.useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(idx, maxStepIndex));
      setActiveStepIndex(clamped);
    },
    [maxStepIndex]
  );

  const value = React.useMemo<OnboardingContextValue>(
    () => ({
      isTourOpen,
      activeScope,
      activeStepIndex,
      startTour,
      closeTour,
      nextStep,
      prevStep,
      goToStep,
      hasSeenScope,
      markScopeSeen,
      resetScope,
      hydrated,
    }),
    [
      isTourOpen,
      activeScope,
      activeStepIndex,
      startTour,
      closeTour,
      nextStep,
      prevStep,
      goToStep,
      hasSeenScope,
      markScopeSeen,
      resetScope,
      hydrated,
    ]
  );

  return <OnboardingContext.Provider value={value}>{children}</OnboardingContext.Provider>;
}

export function useOnboarding(): OnboardingContextValue {
  return React.useContext(OnboardingContext);
}
