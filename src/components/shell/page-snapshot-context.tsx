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
  const lastSerializedRef = React.useRef<string | null>(null);
  const lastPageIdRef = React.useRef<
    HelperPageSnapshotRequest["pageId"] | null
  >(null);
  const serialized = snapshot ? JSON.stringify(snapshot) : null;

  React.useEffect(() => {
    if (!snapshot || serialized === null) {
      if (lastPageIdRef.current) {
        clearSnapshot(lastPageIdRef.current);
        lastPageIdRef.current = null;
      }
      lastSerializedRef.current = null;
      return;
    }

    if (serialized === lastSerializedRef.current) {
      return;
    }

    lastSerializedRef.current = serialized;
    lastPageIdRef.current = snapshot.pageId;
    publishSnapshot(snapshot);
  }, [clearSnapshot, publishSnapshot, serialized, snapshot]);

  React.useEffect(() => {
    return () => {
      if (lastPageIdRef.current) {
        clearSnapshot(lastPageIdRef.current);
        lastPageIdRef.current = null;
      }
      lastSerializedRef.current = null;
    };
  }, [clearSnapshot]);
}
