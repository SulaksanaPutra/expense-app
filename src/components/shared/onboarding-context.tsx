"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import {
  MODAL_GUIDES,
  PAGE_TOURS,
  getRouteTourScope,
} from "@/components/shared/utils/tour-steps";

export interface OnboardingProviderProps {
  userId?: string | null;
  children: React.ReactNode;
}

const STORAGE_KEY_PREFIX = "ledgersplit:onboarding:v2:";
const ONBOARDING_STORAGE_EVENT = "ledgersplit:onboarding-change";

export function getOnboardingStorageKey(userId?: string | null): string {
  const normalized =
    userId && userId.trim().length > 0 ? userId.trim() : "guest";
  return `${STORAGE_KEY_PREFIX}${normalized}`;
}

const DEFAULT_CONTEXT_VALUE = {
  isTourOpen: false,
  activeScope: null as keyof typeof PAGE_TOURS | null,
  activeStepIndex: 0,
  startTour: (_scope?: keyof typeof PAGE_TOURS) => {
    void _scope;
  },
  closeTour: (_markSeen?: boolean) => {
    void _markSeen;
  },
  nextStep: () => {},
  prevStep: () => {},
  goToStep: (_idx: number) => {
    void _idx;
  },
  hasSeenScope: (
    _scope: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES,
  ) => {
    void _scope;
    return false;
  },
  markScopeSeen: (
    _scope: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES,
  ) => {
    void _scope;
  },
  resetScope: (_scope: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES) => {
    void _scope;
  },
  hydrated: false,
};

const OnboardingContext = React.createContext(DEFAULT_CONTEXT_VALUE);

function subscribeNoop(): () => void {
  return () => {};
}

function parsePersistedSeenScopes(
  raw: string | null,
): Partial<Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>> {
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as Partial<{
      seenScopes: Partial<
        Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
      >;
    }>;
    const seenScopes: Partial<
      Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
    > = {};
    if (parsed.seenScopes && typeof parsed.seenScopes === "object") {
      for (const [key, val] of Object.entries(parsed.seenScopes)) {
        if (val === true) {
          seenScopes[
            key as keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES
          ] = true;
        }
      }
    }
    return seenScopes;
  } catch (err) {
    console.warn("Onboarding parse error:", err);
  }
  const emptyScopes: Partial<
    Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
  > = {};
  return emptyScopes;
}

function writePersistedState(
  storageKey: string,
  state: {
    seenScopes: Partial<
      Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
    >;
  },
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  } catch (err) {
    console.warn("Onboarding storage error:", err);
  }
}

export function OnboardingProvider({
  userId,
  children,
}: OnboardingProviderProps) {
  const pathname = usePathname();
  const storageKey = React.useMemo(
    () => getOnboardingStorageKey(userId),
    [userId],
  );

  const [isTourOpen, setIsTourOpen] = React.useState(false);
  const [activeScope, setActiveScope] = React.useState<
    keyof typeof PAGE_TOURS | null
  >(null);
  const [activeStepIndex, setActiveStepIndex] = React.useState(0);
  const [inMemorySeenByKey, setInMemorySeenByKey] = React.useState<
    Record<
      string,
      Partial<Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>>
    >
  >({});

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
    let snapshot: string | null = null;
    try {
      snapshot = window.localStorage.getItem(storageKey);
    } catch (err) {
      console.warn("Onboarding storage error:", err);
    }
    return snapshot;
  }, [storageKey]);

  const rawPersisted = React.useSyncExternalStore(
    subscribeOnboardingStorage,
    getOnboardingSnapshot,
    () => null,
  );

  const seenScopes = React.useMemo<
    Partial<Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>>
  >(
    () => ({
      ...parsePersistedSeenScopes(rawPersisted),
      ...(inMemorySeenByKey[storageKey] ?? {}),
    }),
    [rawPersisted, inMemorySeenByKey, storageKey],
  );

  const markScopeSeen = React.useCallback(
    (scope: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES) => {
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
      const next: Partial<
        Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
      > = { ...current, [scope]: true };
      writePersistedState(storageKey, { seenScopes: next });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(ONBOARDING_STORAGE_EVENT));
      }
    },
    [getOnboardingSnapshot, storageKey],
  );

  const resetScope = React.useCallback(
    (scope: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES) => {
      setInMemorySeenByKey((prev) => {
        const currentForKey = prev[storageKey];
        if (!currentForKey?.[scope]) return prev;
        const nextForKey: Partial<
          Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
        > = { ...currentForKey };
        delete nextForKey[scope];
        return { ...prev, [storageKey]: nextForKey };
      });
      const current = parsePersistedSeenScopes(getOnboardingSnapshot());
      if (!current[scope]) return;
      const next: Partial<
        Record<keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES, true>
      > = { ...current };
      delete next[scope];
      writePersistedState(storageKey, { seenScopes: next });
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event(ONBOARDING_STORAGE_EVENT));
      }
    },
    [getOnboardingSnapshot, storageKey],
  );

  const hasSeenScope = React.useCallback(
    (scope: keyof typeof PAGE_TOURS | keyof typeof MODAL_GUIDES) =>
      Boolean(seenScopes[scope]),
    [seenScopes],
  );

  const startTour = React.useCallback(
    (scope?: keyof typeof PAGE_TOURS) => {
      const resolvedScope =
        scope ?? getRouteTourScope(pathname ?? "") ?? "dashboard";
      setActiveScope(resolvedScope);
      setActiveStepIndex(0);
      setIsTourOpen(true);
    },
    [pathname],
  );

  const closeTour = React.useCallback(
    (markSeen = false) => {
      setIsTourOpen(false);
      if (markSeen && activeScope) {
        markScopeSeen(activeScope);
      }
    },
    [activeScope, markScopeSeen],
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
    [maxStepIndex],
  );

  const value = React.useMemo(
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
    ],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  return React.useContext(OnboardingContext);
}
