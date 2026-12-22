"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import type { HelperPageSnapshotRequest } from "@/dto/ai-helper";

export interface PageSnapshotContextValue {
  snapshot: HelperPageSnapshotRequest | null;
  publishSnapshot: (next: HelperPageSnapshotRequest) => void;
  clearSnapshot: (pageId?: HelperPageSnapshotRequest["pageId"]) => void;
}

const NOOP_PAGE_SNAPSHOT_CONTEXT: PageSnapshotContextValue = {
  snapshot: null,
  publishSnapshot: () => {},
  clearSnapshot: () => {},
};

const PageSnapshotContext =
  React.createContext<PageSnapshotContextValue | null>(null);

export interface PageSnapshotProviderProps {
  children: React.ReactNode;
}

export function PageSnapshotProvider({ children }: PageSnapshotProviderProps) {
  const pathname = usePathname();
  const [trackedPathname, setTrackedPathname] = React.useState(pathname);
  const [snapshot, setSnapshot] =
    React.useState<HelperPageSnapshotRequest | null>(null);

  if (trackedPathname !== pathname) {
    setTrackedPathname(pathname);
    if (snapshot && pathname && snapshot.pathname !== pathname) {
      setSnapshot(null);
    }
  }

  const publishSnapshot = React.useCallback(
    (next: HelperPageSnapshotRequest) => {
      setSnapshot(next);
    },
    [],
  );

  const clearSnapshot = React.useCallback(
    (pageId?: HelperPageSnapshotRequest["pageId"]) => {
      setSnapshot((prev) => {
        if (!prev) return null;
        if (pageId && prev.pageId !== pageId) return prev;
        return null;
      });
    },
    [],
  );

  const effectiveSnapshot =
    snapshot && pathname && snapshot.pathname !== pathname ? null : snapshot;

  const value = React.useMemo<PageSnapshotContextValue>(
    () => ({
      snapshot: effectiveSnapshot,
      publishSnapshot,
      clearSnapshot,
    }),
    [clearSnapshot, effectiveSnapshot, publishSnapshot],
  );

  return (
    <PageSnapshotContext.Provider value={value}>
      {children}
    </PageSnapshotContext.Provider>
  );
}

export function usePageSnapshot(): PageSnapshotContextValue {
  return React.useContext(PageSnapshotContext) ?? NOOP_PAGE_SNAPSHOT_CONTEXT;
}

export function usePublishPageSnapshot(
  snapshot: HelperPageSnapshotRequest | null,
): void {
  const { publishSnapshot, clearSnapshot } = usePageSnapshot();
  const serialized = snapshot ? JSON.stringify(snapshot) : null;
  const lastSerializedRef = React.useRef<string | null>(null);
  const lastPageIdRef = React.useRef<
    HelperPageSnapshotRequest["pageId"] | undefined
  >(undefined);
  const clearSnapshotRef = React.useRef(clearSnapshot);

  React.useEffect(() => {
    clearSnapshotRef.current = clearSnapshot;
  }, [clearSnapshot]);

  React.useEffect(() => {
    if (serialized === null) {
      if (lastSerializedRef.current !== null) {
        const previousPageId = lastPageIdRef.current;
        lastSerializedRef.current = null;
        lastPageIdRef.current = undefined;
        clearSnapshot(previousPageId);
      }
      return;
    }
    if (lastSerializedRef.current === serialized) {
      return;
    }
    const parsed = JSON.parse(serialized) as HelperPageSnapshotRequest;
    lastSerializedRef.current = serialized;
    lastPageIdRef.current = parsed.pageId;
    publishSnapshot(parsed);
  }, [clearSnapshot, publishSnapshot, serialized]);

  React.useEffect(() => {
    return () => {
      const previousPageId = lastPageIdRef.current;
      if (previousPageId !== undefined) {
        clearSnapshotRef.current(previousPageId);
      }
      lastSerializedRef.current = null;
      lastPageIdRef.current = undefined;
    };
  }, []);
}
